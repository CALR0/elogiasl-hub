-- ════════════════════════════════════════════════════════════════════════════
-- Portal Elogia — Básicos › Usuario › Crear usuario Silogtran · 2026-11-28
--
-- Módulo nuevo "Básicos" (como en Silogtran) con el submódulo "Usuario" y la
-- funcionalidad "Crear usuario Silogtran": crea en Silogtran el usuario de un
-- conductor que ya existe como tercero, buscándolo por documento.
-- Nadie tiene acceso hasta que se le dé en Configuración › Roles.
-- ════════════════════════════════════════════════════════════════════════════

insert into public.modulos (clave, padre, nombre, orden) values
  ('basicos',                                  null,              'Básicos',                 3),
  ('basicos.usuario',                          'basicos',         'Usuario',                 1),
  ('basicos.usuario.crear-usuario-silogtran',  'basicos.usuario', 'Crear usuario Silogtran', 1)
on conflict (clave) do nothing;
