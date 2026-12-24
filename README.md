# Constancia

App personal de hábitos para aprender idiomas y lograr un cambio físico: tareas diarias, checks, rachas y (próximamente) registro de progreso con audios y fotos.

## Fase 1 (esta versión)
- Tareas diarias por área (🗣️ Idioma / 💪 Físico), con días de la semana y **versión mínima** para días difíciles.
- Checks diarios: completa o mínima. Se puede regresar a días anteriores.
- Rachas general y por área, regla "nunca fallar dos veces", días de descanso, mejor racha y mapa de calor de 20 semanas.
- Sincroniza entre iPhone y computadora con Supabase. Sin configurar, funciona en **modo demo** (solo en el dispositivo).
- Instalable como app (PWA), modo oscuro automático.

## Ensayar guiones
En **Idioma → Voz → Mi guion** puedes pegar un guion en español, leerlo mientras grabas (hasta 5 minutos) y ver duración, palabras por minuto y muletillas. El guion se queda en ese dispositivo y el audio del ensayo no se guarda.

## Estructura
```
index.html            pantalla principal
css/styles.css        estilos
js/config.js          ← aquí van tu URL y clave pública de Supabase
js/store.js           datos (Supabase o modo demo)
js/streaks.js         lógica de fechas y rachas
js/app.js             pantallas e interacción
sw.js                 service worker (abre sin conexión)
manifest.webmanifest  datos para instalar la app
supabase/schema.sql   tablas + seguridad (RLS)
```

## Seguridad
- Row Level Security: cada usuario solo puede leer y escribir sus propias filas.
- En `config.js` va solo la clave **pública** (publishable/anon). Nunca la secret/service_role.
- Después de crear tu cuenta, desactiva los registros nuevos en Supabase.

La guía completa de instalación viene aparte, en el PDF "Guia de instalacion Constancia".
