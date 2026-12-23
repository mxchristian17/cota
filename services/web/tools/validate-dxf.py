#!/usr/bin/env python3
"""Valida archivos DXF con ezdxf (un lector estricto, ajeno a Cota): los abre sin reparar y corre su auditoría.

Uso:  pip install ezdxf && python3 tools/validate-dxf.py archivo.dxf [otro.dxf ...]
Sale con 1 si alguno no abre, tiene errores o necesitó reparaciones.
"""
import sys

import ezdxf


def check(path: str) -> bool:
    try:
        doc = ezdxf.readfile(path)
    except (ezdxf.DXFError, OSError, ValueError, TypeError, AttributeError) as err:
        print(f"FALLA {path}: {type(err).__name__}: {err}")
        return False
    audit = doc.audit()
    issues = [*audit.errors, *audit.fixes]
    for issue in issues[:20]:
        print(f"  {issue.message}")
    print(f"{'FALLA' if issues else 'OK   '} {path}: {doc.dxfversion}, {len(doc.modelspace())} objetos, {len(issues)} problemas")
    return not issues


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sys.exit(0 if all([check(path) for path in sys.argv[1:]]) else 1)
