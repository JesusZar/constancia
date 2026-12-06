# Constancia

App personal de hábitos para aprender idiomas y lograr un cambio físico: tareas diarias, checks, rachas y (próximamente) registro de progreso con audios y fotos.

## Funciones
- Tareas diarias por área (🗣️ Idioma / 💪 Físico), con días de la semana y **versión mínima** para días difíciles.
- Checks diarios: completa o mínima. Se puede regresar a días anteriores.
- Rachas general y por área, regla "nunca fallar dos veces", días de descanso, mejor racha y mapa de calor de 20 semanas.
- Sincroniza entre iPhone y computadora con Supabase. Sin configurar, funciona en **modo demo** (solo en el dispositivo).
- Instalable como app (PWA), modo oscuro automático.

## Estructura
```
index.html              pantalla principal
css/styles.css          estilos
js/config.js            ← URL y clave pública de Supabase
js/store.js             datos (Supabase o modo demo)
js/streaks.js           fechas y rachas
js/app.js               Hoy, Progreso, Más (tareas y ajustes)
js/voice.js             Idioma → Voz (grabadora, transcripción, comparación)
js/vocab.js             Idioma → Palabras (repaso espaciado)
js/physical.js          Físico (fotos, comparador, timelapse, medidas)
js/progress.js          resumen semanal y logros
js/sync.js              modo sin internet
js/exporter.js          respaldo .zip
js/push.js              recordatorios (cliente)
sw.js                   service worker (sin conexión + notificaciones)
supabase/schema.sql     fase 1
supabase/fase2.sql      audios
supabase/fase3.sql      fotos, medidas, notas, vocabulario, recordatorios
supabase/recordatorios.sql            tarea programada cada 15 min
supabase/functions/recordatorios/     función que envía las notificaciones
```

## Seguridad
- Row Level Security: cada usuario solo puede leer y escribir sus propias filas.
- En `config.js` va solo la clave **pública** (publishable/anon). Nunca la secret/service_role.
- Después de crear tu cuenta, desactiva los registros nuevos en Supabase.

La guía completa de instalación viene aparte, en el PDF "Guia de instalacion Constancia".
