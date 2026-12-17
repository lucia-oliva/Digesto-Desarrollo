# Requisitos de CQ-09 · AUD-21 y AUD-22

## Diagnóstico

Antes del cambio, Supertest ejecutó un alta JSON válida con un trigger que rechazó el INSERT en auditoria_normativa. El servicio real capturó el error y devolvió `ok: false`. La aserción conjunta de HTTP 500 y estado original falló. El servidor respondió 201 y una segunda conexión leyó la normativa, una relación, una etiqueta nueva y su asociación. La tabla de auditoría quedó vacía.

## Criterios de cierre

- **AUD-21.** Un fallo intermedio revierte la normativa, sus relaciones, las etiquetas, sus asociaciones y el evento de auditoría. En baja lógica, restauración y publicación, el estado y el evento deben confirmarse juntos. El actor proviene del usuario autenticado por el servidor mediante `req.user.sub` (AUD-13).
- **PDF.** Un alta fallida elimina el temporal y el definitivo de ese intento. Si falla un reemplazo, deben conservarse la referencia y los bytes del PDF anterior.
- **AUD-22.** Verificar el contrato del helper con Jest y los resultados HTTP con Supertest. Comparar las filas desde otra conexión MariaDB y examinar el directorio antes de limpiarlo. Cubrir fallos en cada escritura del alta, en la edición y en los cambios de estado, más las operaciones exitosas.

[Implementación y despliegue](plan.md) · [Pruebas y resultados](validation.md)
