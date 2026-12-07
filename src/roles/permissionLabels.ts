import { SERVER_PERMISSIONS } from '@discordia/core';
import type { ServerPermission, ServerRole } from '@discordia/core';

export const permissionLabels: Record<ServerPermission, { title: string; description: string }> = {
  ADMINISTRATOR: {
    title: 'Administrador',
    description:
      'Concede todos los permisos del servidor y omite los permisos de canal. La gestión de roles sigue limitada por la jerarquía.',
  },
  MANAGE_ROLES: {
    title: 'Gestionar roles',
    description:
      'Permite crear y gestionar roles inferiores, sin conceder permisos que la persona no posee. No concede administración general.',
  },
  CREATE_INVITES: {
    title: 'Crear invitaciones',
    description:
      'Permite generar invitaciones al servidor. No concede por sí solo la administración ni la revocación de invitaciones.',
  },
  VIEW_CHANNEL: {
    title: 'Ver canales',
    description: 'Permite acceder a los canales, sujeto a sus permisos específicos.',
  },
  SEND_MESSAGES: {
    title: 'Enviar mensajes',
    description: 'Permite enviar mensajes en canales de texto a los que se tenga acceso.',
  },
  CONNECT_VOICE: {
    title: 'Conectarse a voz',
    description: 'Permite entrar a canales de voz a los que se tenga acceso.',
  },
  MENTION_ROLES: {
    title: 'Mencionar roles',
    description: 'Permite mencionar un rol para notificar a sus integrantes.',
  },
  MENTION_EVERYONE: {
    title: 'Mencionar a todo el servidor',
    description: 'Permite usar @everyone para notificar a todos los miembros del servidor.',
  },
  MANAGE_EMOJIS: {
    title: 'Gestionar emojis',
    description:
      'Permite cargar y eliminar los emojis personalizados del servidor. Solo se concede con un rol.',
  },
  PIN_MESSAGES: {
    title: 'Fijar mensajes',
    description: 'Permite fijar y desfijar mensajes de cualquier miembro en los canales de texto.',
  },
  MANAGE_MESSAGES: {
    title: 'Gestionar mensajes',
    description: 'Permite eliminar mensajes de cualquier miembro en los canales de texto.',
  },
};

export function isKnownServerPermission(permission: string): permission is ServerPermission {
  return SERVER_PERMISSIONS.some((known) => known === permission);
}

export function permissionSummary(role: Pick<ServerRole, 'permissions'>): string {
  if (role.permissions.length === 0) return 'Sin permisos';
  return role.permissions
    .map((permission) =>
      isKnownServerPermission(permission) ? permissionLabels[permission].title : permission,
    )
    .join(' · ');
}

export function equalPermissions(a: readonly string[], b: readonly string[]): boolean {
  const left = [...new Set(a)].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((item, index) => item === right[index]);
}
