import { describe, expect, it } from "vitest";
import { maskCep, maskCnpj, maskCpf, maskPhone } from "../masks";

describe("masks", () => {
  it("formatea CPF completo, parcial y truncando dígitos extra", () => {
    expect(maskCpf("12345678901")).toBe("123.456.789-01");
    expect(maskCpf("123.456")).toBe("123.456");
    expect(maskCpf("12345678901234")).toBe("123.456.789-01");
    expect(maskCpf("")).toBe("");
  });

  it("formatea CNPJ completo y parcial", () => {
    expect(maskCnpj("12345678000195")).toBe("12.345.678/0001-95");
    expect(maskCnpj("12345")).toBe("12.345");
  });

  it("formatea teléfono móvil de 11 dígitos y fijo de 10", () => {
    expect(maskPhone("11987654321")).toBe("(11) 98765-4321");
    expect(maskPhone("1133334444")).toBe("(11) 3333-4444");
    expect(maskPhone("11")).toBe("11");
  });

  it("formatea CEP y descarta caracteres no numéricos", () => {
    expect(maskCep("01310100")).toBe("01310-100");
    expect(maskCep("01310")).toBe("01310");
    expect(maskCep("abc")).toBe("");
  });
});
