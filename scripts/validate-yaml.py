#!/usr/bin/env python3
"""Validate every pure-YAML file in the repo (Helm values/overlays/Chart.yaml,
observability configs, compose, CI workflows, .env examples excluded).

Helm *templates* (.tpl, templates/*.yaml containing {{ }}) are deliberately
skipped — they are Go-template syntax, not YAML; helm lint validates them.
"""
import os
import pathlib
import sys
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP_DIRS = {"node_modules", ".next", ".git", "dist", "target", ".turbo", "coverage", "apps/api/node_modules"}
GLOBALS_YAML_EXT = {".yml", ".yaml"}


def is_helm_template(path: pathlib.Path) -> bool:
    rel = path.relative_to(ROOT).as_posix()
    return rel.startswith("infrastructure/helm/") and (
        path.suffix == ".tpl" or ("templates/" in rel and path.name.endswith((".yaml", ".yml")))
    )


def walk_files():
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            yield pathlib.Path(dirpath) / name


def main() -> int:
    failures = 0
    checked = 0
    for path in sorted(walk_files()):
        if path.suffix not in GLOBALS_YAML_EXT:
            continue
        rel = path.relative_to(ROOT)
        if is_helm_template(path):
            continue
        try:
            with path.open(encoding="utf-8") as fh:
                list(yaml.safe_load_all(fh))
            checked += 1
        except yaml.YAMLError as exc:
            failures += 1
            print(f"YAML ERROR  {rel}: {exc}")
        except UnicodeDecodeError as exc:
            failures += 1
            print(f"ENCODING ERROR  {rel}: {exc}")
    print(f"validated {checked} YAML files, {failures} failures")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
