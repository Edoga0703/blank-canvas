import { describe, expect, it, vi } from "vitest";
import { registerTenantCacheReset, resetTenantClientCaches } from "../tenant-cache-reset";

describe("tenant-cache-reset", () => {
  it("ejecuta resetters registrados con el companyId y permite desregistrarlos", () => {
    const fnA = vi.fn();
    const fnB = vi.fn();
    const unsubA = registerTenantCacheReset(fnA);
    const unsubB = registerTenantCacheReset(fnB);

    resetTenantClientCaches("company-123");
    expect(fnA).toHaveBeenCalledTimes(1);
    expect(fnA).toHaveBeenCalledWith("company-123");
    expect(fnB).toHaveBeenCalledTimes(1);
    expect(fnB).toHaveBeenCalledWith("company-123");

    unsubA();
    resetTenantClientCaches(undefined);
    expect(fnA).toHaveBeenCalledTimes(1);
    expect(fnB).toHaveBeenCalledTimes(2);
    expect(fnB).toHaveBeenLastCalledWith(undefined);

    unsubB();
  });

  it("aisla excepciones de un resetter para que los demás sigan ejecutándose", () => {
    const failing = vi.fn(() => {
      throw new Error("boom");
    });
    const healthy = vi.fn();
    const unsubFail = registerTenantCacheReset(failing);
    const unsubOk = registerTenantCacheReset(healthy);

    expect(() => resetTenantClientCaches("company-abc")).not.toThrow();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveBeenCalledWith("company-abc");

    unsubFail();
    unsubOk();
  });
});
