# V51.4 — preparación local 6A.1

2026-11-14. Sin acceso remoto, credenciales, ejecución SQL, staging de Git,
commits, push ni despliegues. Sólo documentación modificada en esta etapa.

## Hash: corrección del diagnóstico de 6A

No hay referencia obsoleta de v48-lifecycle.js. El hash de bytes CRLF es
`5b8c8ff3ce5ee619356f1a6fead33816051446491cac234ccf9a8556041aad46`;
normalizando CRLF a LF es
`2518b552ed1e98981179d97323940695be36e93f43fb250856a25fab53e87837`.
El segundo coincide con index.html y sw.js. v49-release.cjs y el worker
normalizan finales de línea; el SRI acepta ambas variantes. static-check.cjs
imprime el hash crudo, no el hash de publicación. No se reselló ni modificó runtime.

## Estado y evidencia

4C.2, 4D y 4E están cerrados localmente según los informes enlazados en README.
Bloque 5 está implementado en index.html y cubierto por tests-v514-repeat.cjs:
reutiliza el plan final con IDs nuevos, mantiene prescripciones y notas, descarta
progreso, conserva el original, bloquea ejercicios incompatibles y sesiones activas,
y exige V48/capacidad antes de iniciar. No requiere SQL adicional.
Los informes anteriores se preservan como antecedentes, sin convertir pruebas
sintéticas en evidencia de Supabase/PostgREST/JWT/RLS real.

## Inventario y selección propuesta (sin git add)

La selección distingue versionado del repositorio y publicación web: .vercelignore
ya excluye documentación, pruebas, SQL y los materiales ajenos. No existe .gitignore
en la raíz; las exclusiones Git siguientes son propuestas, no reglas aplicadas.

| Estado/grupo | Decisión propuesta |
| --- | --- |
| Modificados: index.html, sw.js, v48-lifecycle.js | Versionar juntos como implementación y sellado vigente V51.4. |
| Modificado: tests-v31.html | Versionar ajuste del arnés: delimita startSession por renderSession, sin ventana fija de 2500 caracteres; cambio preexistente, sin tocarlo aquí. |
| Nuevos: tests-v514-browser.cjs, tests-v514-editor-browser.cjs, tests-v514-editor.cjs, tests-v514-flow.cjs, tests-v514-generator.cjs, tests-v514-history.cjs, tests-v514-repeat.cjs, tests-v514-start-browser.cjs, tests-v514-start.cjs | Versionar toda la cobertura V51.4; flow es módulo del runner, no prueba autónoma. |
| Nuevos: docs/RESULTADOS-V514-4C2.md, docs/RESULTADOS-V514-4D.md, docs/RESULTADOS-V514-4E.md | Versionar evidencia local. |
| Nuevos: supabase/v514/*.sql, README.md, ENTORNO-4C1B.md, RESULTADOS-4C1C.md, RESULTADOS-4C1D.md, PREPARACION-6A1.md, run-isolated.cjs, seal-capability.cjs, static-check.cjs | Versionar contrato, pruebas, procedimientos e informes; ninguna ejecución remota implícita. |
| Nuevos: supabase/v514/.pg-last-run.local.txt, .pg-tools-path.local.txt | Excluir de Git: punteros de máquina. No leer ni publicar credenciales. |
| Nuevo: supabase/v514/resultados-4c1c.json | Excluir de la selección de publicación: evidencia generada específica de máquina; conservar localmente, con informe Markdown versionable. |
| Nuevos: VODAFIT_HANDOFF_CLAUDE_CODEX.md, docs/auditoria-materiales-v45-v47.md, docs/v48-propuesta-migracion.md, docs/v48-migracion-propuesta.sql, docs/v48-verificaciones-adicionales.sql, supabase-migration-v35.sql | Archivos históricos: excluir del lote V51.4; revisar y versionar por separado como antecedentes, sin tratar propuestas antiguas como migraciones vigentes. |
| Nuevos: staging/v48/00_preflight.sql, 09_verificar_instalacion.sql, 11_baseline_metadatos.sql, baseline_v47.sql, BASELINE_V47.md, README.md, baseline_v47.esperado.json, comparar-baseline.cjs, fixture-rutina.json, validar-paquete.cjs | Paquete histórico V48: excluir del lote V51.4; candidato a versionado separado tras revisar que fixtures y metadatos sean publicables. |
| Nuevos: staging/v48/acta-pruebas.csv, validacion-offline.json | Excluir del lote: acta/evidencia local; conservar y revisar antes de cualquier versionado. |
| Nuevos: Ejecucion correcta/BONOS 2.pdf, Recetas nutricion/Recetas app Voda.pdf, Rutinas y estiramientos/BONOS 3_Actualizado.pdf.pdf, VF logo.png | Excluir del lote y de publicación: materiales fuente ajenos a V51.4. No borrar. |
| Nuevos: ejercicios/anatomia/curl-biceps-anatomia.jpeg, curl-inclinado-anatomia.jpeg, plancha-anatomia.png; integracion-anatomia.html, prototipo-anatomia.html, pruebas-tamano.html | Excluir del lote: medios/prototipos ajenos; no borrar ni incorporar mappings. |

No se agregaron archivos ni se cambiaron exclusiones. Antes de seleccionar Git,
revisar los antecedentes aparte y confirmar que el lote incluya todos los tests y
documentos enlazados. No se afirma que los archivos históricos estén libres de datos
sensibles: esa revisión queda pendiente si se decide incorporarlos.

## Verificación 6A.1

- v49-release.cjs: PASS en modo lectura (SRI, hashes, versiones, sintaxis).
- tests-v514-start.cjs: 43 PASS; generator: 14 PASS; editor: 15 PASS.
- tests-v513-confirmation.cjs: 8 PASS.
- tests-v514-repeat.cjs: 7 escenarios PASS en Edge headless, servidor loopback,
  SDK sintético y peticiones externas bloqueadas; código de salida 0.
- static-check.cjs y seal-capability.cjs --check: PASS; sin ejecutar SQL.
- No se repitió PostgreSQL ni se usaron validadores antiguos ligados a V48 RC1.

Compatibilidad remota, migración coordinada, rollback posterior al commit y
publicación siguen pendientes de verificación/autorización separadas. Timer,
sesiones, lógica de producto y SQL no cambiaron en 6A.1.
