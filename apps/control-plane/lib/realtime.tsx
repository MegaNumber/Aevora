'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { getToken } from './api';
import { getTraceparent, telemetry } from './telemetry';
import type { LiveEvent } from './types';

const REALTIME_URL = process.env.NEXT_PUBLIC_REALTIME_URL ?? 'http://localhost:5000';
const MAX_EVENTS = 120;

/** Dispatched by setToken() so same-tab providers react without a reload. */
export const AUTH_CHANGED_EVENT = 'aevora:auth-changed';

interface RealtimeContextValue {
  socket: Socket | null;
  connected: boolean;
  events: LiveEvent[];
  clearEvents: () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  socket: null,
  connected: false,
  events: [],
  clearEvents: () => undefined,
});

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const eventsRef = useRef<LiveEvent[]>([]);
  const [token, setTokenState] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : getToken(),
  );

  // Track auth changes: the provider is mounted before login, so the socket
  // must (re)connect when a token appears and drop when it is removed.
  useEffect(() => {
    const sync = () => setTokenState(getToken());
    window.addEventListener('storage', sync);
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(AUTH_CHANGED_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setConnected(false);
      setSocket(null);
      eventsRef.current = [];
      setEvents([]);
      return;
    }

    const client = io(REALTIME_URL, {
      // traceparent lets the gateway attribute socket logs to the session trace.
      auth: { token, traceparent: getTraceparent() },
      transports: ['websocket'],
      reconnectionAttempts: Infinity,
    });

    client.on('connect', () => {
      setConnected(true);
      telemetry.realtime('connected');
    });
    client.on('disconnect', (reason) => {
      setConnected(false);
      telemetry.realtime('disconnected', reason);
    });
    client.on('connect_error', (error) => telemetry.realtime('error', error.message));
    // Socket payloads are runtime data — the gateway sends arbitrary event shapes.
    client.on('event', (event: unknown) => {
      const raw = event as Record<string, unknown>;
      const live: LiveEvent = {
        ...raw,
        id: crypto.randomUUID(),
        // Keep the producer's timestamp when present; fall back to receipt time.
        timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date().toISOString(),
      } as LiveEvent;
      eventsRef.current = [live, ...eventsRef.current].slice(0, MAX_EVENTS);
      setEvents(eventsRef.current);
    });

    setSocket(client);
    return () => {
      client.disconnect();
      setSocket(null);
    };
  }, [token]);

  const clearEvents = useCallback(() => {
    eventsRef.current = [];
    setEvents([]);
  }, []);

  return (
    <RealtimeContext.Provider value={{ socket, connected, events, clearEvents }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
