# Specifications

Features están organizadas en 3 estadios:

## 📋 `backlog/`
Ideas sin validar. Formato: `[NNNN]_FEATURE_NAME.md` o `[NNNN]_SPEC_NAME.md`

Cada SPEC debe pasar `/prompt-score` (≥7/10) antes de mover a `active/`.

## 🚀 `active/`
SPECs en desarrollo (durante `/orchestrate-feature`).

Cuando completa, mueve a `completed/`.

## ✅ `completed/`
SPECs finalizadas con:
- ✅ Código implementado
- ✅ Tests pasando
- ✅ Documentación actualizada
- ✅ Retrospectiva documentada

---

## Numeración

Todas las SPECs usan numeración incremental:

```
0001_SPEC_ArchitectureFoundation.md
0002_FEATURE_BLEConnectionManager.md
0003_FEATURE_UDSProtocolHandler.md
...
```

**Ventajas**:
- Referencia rápida: "Trabaja en 0006" vs nombre largo
- Orden cronológico automático
- Fácil tracking en commits

---

## Template SPEC

Ver `CLAUDE.md §5` para template completo.

Secciones críticas:
- Objetivo (1 frase clara)
- Requisitos Funcionales (RF1, RF2, ...)
- Criterios de Aceptación (CA1, CA2, ...)
- Restricciones Arquitectónicas (SOLID, Clean Arch)
- Archivos Afectados
- Tests Requeridos

---

## Workflow

```
Crear idea → Escribir SPEC → /prompt-score → Mover a active/
    ↓
    /orchestrate-feature [NNNN]
    ↓
    Código + Tests + Docs → Review ✓
    ↓
    Mover a completed/ → Próxima SPEC
```

---

**Primer SPEC**: 0001_SPEC_ArchitectureFoundation.md ← Empieza aquí
