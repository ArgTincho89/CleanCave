# Changelog

## v1.8.1

- **Nombres**: cada integrante solo puede puntear desde su propia fila; el puntaje del otro se muestra como texto de solo lectura, sin botones ni zona clickeable.
- **PWA**: caché actualizada a v10 para forzar la descarga limpia de los assets.

## v1.8.0

- **Nombres**: nueva sección compartida del hogar para sugerir nombres y puntear cada uno con -1, 1, 2, 3, 4 o 5, incluidas las propias sugerencias.
- **Ranking y veto**: los nombres se ordenan por puntaje total descendente; un -1 de cualquier integrante deja el nombre al final, con la etiqueta "Vetado" y visible en la lista.
- **Gestión compartida**: cualquier integrante puede eliminar una sugerencia, con confirmación en dos pasos.
- **PWA**: caché actualizada a v9 para forzar la descarga limpia de los assets.

## v1.7.3

- **Calendario → "Nuevo evento" desde el detalle del día**: al hacer click en un día que ya tiene eventos se abre el detalle, y ahora esa pantalla también tiene el botón "Nuevo evento".
- **Formulario prellenado con ese día**: el botón cierra el detalle y abre el formulario con la fecha inicial y la fecha final ya puestas en ese día. Antes, para agregar un segundo evento al mismo día había que volver a la barra superior y corregir la fecha a mano.
- **PWA**: caché actualizada a v8 para forzar la descarga limpia de los assets.

## v1.7.2

- **Versus — tablero VS en columnas**: el tablero ahora es un enfrentamiento de dos columnas verticales de igual ancho, cada una con el nombre del usuario al tope. La línea vertical central es contínua de arriba a abajo: pasa entre los nombres, bajo la separación horizontal y entre las tarjetas. Se reemplazó el "VS" de texto central por la línea contínua.
- **Columnas independientes**: cada columna crece verticalmente por su cuenta — la columna con más tarjetas no estira a la otra y la línea central acompaña el alto total.
- **PWA**: caché actualizada a v7 para forzar la descarga limpia de los assets.

## v1.7.1

- **Versus — tabla en T**: el tablero ahora es una tabla en forma de T: los nombres con avatar arriba en el yugo horizontal (con "VS" al medio) y las pruebas en dos columnas debajo, separadas por una línea central.
- **Textos de Versus simplificados**: subtítulo "La batalla por ver quién es más de Virgo", placeholder "Escribí una prueba…", sin rótulos por persona bajo los nombres y sin los mensajes de estado vacío del tablero.
- **Fix de estabilidad al publicar**: todos los accesos DOM del módulo Versus tienen guards contra null; ya no explota "Cannot set properties of null (setting \"hidden\")" al publicar una prueba (típico de HTML/JS mezclados entre deploys).
- **PWA**: caché actualizada a v6 para forzar la descarga limpia de los assets.

## v1.7.0

- **Versus**: nueva sección con tablero lúdico del hogar: cada integrante publica pruebas textuales sobre el otro y cada prueba aparece en la columna de quien la recibe.
- **Duelo en columnas iguales**: los dos lados tienen la misma prominencia, separados por una "VS" central en pantallas de 640px o más (en celular se apilan full-width).
- **Borrado de dos pasos**: solo quien creó una prueba puede eliminarla, con botón que se arma ("¿Seguro?") y se desarma si tocás otra cosa o pasan unos segundos.
- **Etiqueta "Nueva"**: las pruebas de menos de 48 horas muestran un pill de novedad.
- **Seguridad**: el texto de las pruebas se escapa antes de renderizarse: el contenido ajeno nunca genera HTML (se muestra como texto literal).
- **PWA**: caché actualizada a v5 (incluye el nuevo helper de versus).

## v1.6.0

- **Calendario**: nueva sección con calendario mensual compartido del hogar. Eventos de día completo, con horario o de varios días, sin categorías ni tipos predefinidos.
- **Vista mensual**: navegación entre meses, botón "Hoy" y resaltado del día actual.
- **Vista por día**: todos los eventos del día con descripción, horarios y acciones para editarlos o eliminarlos.
- **Desborde de días**: con más de 3 eventos en un día, el resto se agrupa en "+N más" que abre la vista del día (no se pierde ningún evento).
- **Creación**: desde cualquier día del mes (queda prellenado) o desde "Nuevo evento" (arranca en el día actual). Paleta de 10 colores sin significado fijo.
- **PWA**: caché actualizada a v4.

## v1.5.0

- **Configurar semana**: nueva sección con el listado completo de las tareas de la semana en curso y un desplegable por tarea para reasignar a la persona.
- **Propuestas de configuración**: al confirmar, el resto del hogar recibe una notificación con el detalle de los cambios propuestos y puede aceptarlos o rechazarlos.
- **Consenso total**: la propuesta se aplica recién cuando todos los demás integrantes la aceptan; si alguien la rechaza, la semana queda como estaba.
- **Una propuesta a la vez**: no se puede crear una nueva propuesta mientras haya una pendiente en la misma semana, para evitar cambios que se pisen.

## v1.4.3 (hotfix)

- **Semana**: corregido el inicio de semana a las 08:00 del domingo (antes arrancaba a las 00:00, lo que causaba semana incorrecta y tareas en 0).
- **Timezone**: reemplazado Europe/Madrid hardcodeado por variable `TIMEZONE` configurable (default `America/Argentina/Buenos_Aires`).

## v1.4.2

- **Contador**: cantidad de tareas globales activas debajo del formulario.
- **Histórico**: completadas en verde tachado, eliminadas en rojo tachado.

## v1.4.1

- **Tareas globales**: eliminado checkbox innecesario de cada tarjeta.
- **Editar tarea global**: ahora con modal propio (nombre + descripción) igual que las tareas de Configurar tareas.
- **Avatar**: clic en cualquier foto de usuario abre el modal ampliado (antes solo en Perfil).

## v1.4.0

- **Tareas globales**: layout rediseñado — sin metadatos en la tarjeta, botones apilados verticalmente a la derecha.
- **Histórico de tareas globales**: desplegable al final de la página con trazabilidad de creación, finalización y eliminación.
- **Modal de avatar**: ahora tiene botón X para cerrar además del clic fuera.
- **Botón "Borrar caché"**: en pantalla de login para limpiar service worker sin reinstalar la PWA.

## v1.3.0

- **Tareas globales**: listado de tareas únicas del hogar sin incidencia en reparto, estadísticas ni histórico.
- **Historial de versiones**: modal con changelog visible desde la pantalla de login.
- **Cron fix**: reparto semanal solo se ejecuta los domingos a las 8:00 (Europe/Madrid), una sola vez por semana.
- **Auto-generación fix**: no genera tareas antes de las 8am del domingo ni los sábados.
- **9 tests nuevos**: cobertura de todas las rutas de la API de tareas globales.

## v1.2.0

- **Topbar refactor**: navegación separada del topbar como barra sticky independiente con scroll horizontal en mobile.
- **Avatar upload feedback**: muestra preview inmediato de la foto seleccionada y texto "Subiendo..." mientras se procesa.
- **README actualizado**: corrige descripción del layout a topbar + pestañas scrollables.
- **CHANGELOG iniciado**.

## v1.1.0

- **PWA**: service worker con app shell precacheado + cache-first/network-first.
- **OneSignal push notifications**: SDK integrado en frontend y backend.
- **Despliegue en Fly.io**: volumen persistente, secrets, Dockerfile, seed automático.
- **Mobile-first redesign**: CSS responsive con topbar + pestañas scrollables, touch targets 44px.
- Perfil como página (no modal). Avatar upload. Recuperación de contraseña por email.

## v1.0.0

- App base Express + vanilla JS frontend.
- Rotación semanal automática de tareas del hogar.
- Traslado de pendientes ("Atrasada").
- Intercambio de tareas entre integrantes.
- Histórico por semana.
- Estadísticas con gráficos de torta SVG.
- Login / registro de hogar con dos integrantes.
- Sesiones con express-session.
- Tests: 88 tests, >90% statement coverage.
