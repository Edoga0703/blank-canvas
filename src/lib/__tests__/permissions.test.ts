import { describe, expect, it } from "vitest";
import {
  NON_DELEGABLE_PERMISSIONS,
  canAccessRoute,
  hasPermission,
  resolveEffectivePermissions,
} from "../permissions";

describe("permissions", () => {
  it("resolveEffectivePermissions otorga todo a owner, admin y superAdmin", () => {
    for (const opts of [
      { role: "owner" },
      { role: "admin" },
      { role: "atendente", isSuperAdmin: true },
    ]) {
      const perms = resolveEffectivePermissions(opts);
      expect(perms["conversas.view"]).toBe(true);
      expect(perms["configuracoes.billing"]).toBe(true);
      expect(perms["configuracoes.danger_zone"]).toBe(true);
    }
  });

  it("bloquea permisos no delegables para atendente incluso con override", () => {
    const perms = resolveEffectivePermissions({
      role: "atendente",
      customRolePermissions: { "configuracoes.billing": true, "configuracoes.team": true },
      permissionsOverride: { "configuracoes.danger_zone": true, "campanhas.manage": true },
    });
    for (const key of NON_DELEGABLE_PERMISSIONS) {
      expect(perms[key]).toBe(false);
    }
    expect(perms["campanhas.manage"]).toBe(true);
  });

  it("hasPermission y canAccessRoute validan prefijos y rutas con permiso", () => {
    const perms = resolveEffectivePermissions({
      role: "atendente",
      permissionsOverride: { "conteudo.publish": true, "integracoes.manage": false },
    });
    expect(hasPermission(null, "conversas.view")).toBe(false);
    expect(hasPermission(perms, "conteudo.publish")).toBe(true);
    expect(canAccessRoute("/app/conteudo/novo", perms, "atendente")).toBe(true);
    expect(canAccessRoute("/app/integracoes", perms, "atendente")).toBe(false);
    expect(canAccessRoute("/app/usuarios", perms, "atendente")).toBe(false);
    expect(canAccessRoute("/app/usuarios", perms, "owner")).toBe(true);
  });
});
