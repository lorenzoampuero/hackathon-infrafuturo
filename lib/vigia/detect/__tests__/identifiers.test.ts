import { describe, expect, it } from "vitest";
import {
  cpfIsValid, dniIsValid, findIdentifiers, lawsFor, luhnIsValid, maskIdentifiers, nieIsValid, rutIsValid, ssnIsValid,
} from "../identifiers";
import { lawStatus } from "../../laws";

describe("validadores", () => {
  it("RUT con módulo 11", () => {
    expect(rutIsValid("12.345.678-5")).toBe(true);
    expect(rutIsValid("11.111.111-1")).toBe(true);
    expect(rutIsValid("12.345.678-4")).toBe(false);
  });
  it("CPF con dos dígitos verificadores", () => {
    expect(cpfIsValid("529.982.247-25")).toBe(true);
    expect(cpfIsValid("529.982.247-26")).toBe(false);
    expect(cpfIsValid("111.111.111-11")).toBe(false);
  });
  it("SSN descarta áreas y números inválidos", () => {
    expect(ssnIsValid("536-22-1234")).toBe(true);
    expect(ssnIsValid("000-12-3456")).toBe(false);
    expect(ssnIsValid("666-12-3456")).toBe(false);
    expect(ssnIsValid("912-12-3456")).toBe(false);
    expect(ssnIsValid("123-45-6789")).toBe(false);
  });
  it("DNI y NIE con letra de control", () => {
    expect(dniIsValid("12345678Z")).toBe(true);
    expect(dniIsValid("12345678A")).toBe(false);
    expect(nieIsValid("X1234567L")).toBe(true);
    expect(nieIsValid("X1234567T")).toBe(false);
  });
  it("tarjeta con Luhn", () => {
    expect(luhnIsValid("4111 1111 1111 1111")).toBe(true);
    expect(luhnIsValid("4111 1111 1111 1112")).toBe(false);
  });
});

describe("findIdentifiers", () => {
  it("asigna jurisdicción y ley según el país del dato", () => {
    const text = "paciente 12.345.678-5, cliente BR 529.982.247-25, empleado ES 12345678Z";
    const found = findIdentifiers(text);
    expect(found.map((f) => [f.kind, f.jurisdiction])).toEqual([
      ["rut_cl", "CL"], ["cpf_br", "BR"], ["dni_es", "EU"],
    ]);
    expect(lawsFor(found)).toEqual(["cl-21719", "br-lgpd", "eu-gdpr"]);
  });
  it("ignora números con formato correcto pero dígito inválido", () => {
    expect(findIdentifiers("RUT 12.345.678-4 y tarjeta 4111 1111 1111 1112")).toEqual([]);
  });
  it("la huella no contiene el dato y es estable", () => {
    const [a] = findIdentifiers("12.345.678-5");
    const [b] = findIdentifiers("12345678-5");
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toContain("12345678");
  });
});

describe("maskIdentifiers", () => {
  it("enmascara sin dejar rastro del valor", () => {
    const { text, matches } = maskIdentifiers("RUT: 12.345.678-5, tarjeta 4111 1111 1111 1111.");
    expect(text).toBe("RUT: [RUT·CL], tarjeta [Tarjeta·GLOBAL].");
    expect(matches).toHaveLength(2);
  });
});

describe("lawStatus", () => {
  it("Ley 21.719 es exposición futura hasta el 15-oct-2027", () => {
    expect(lawStatus("cl-21719", new Date("2026-12-05"))).toBe("exposicion_futura");
    expect(lawStatus("cl-21719", new Date("2027-10-15"))).toBe("vigente");
    expect(lawStatus("eu-gdpr", new Date("2026-12-05"))).toBe("vigente");
  });
});

describe("CPF con guion y sin puntos", () => {
  it("encuentra 123456789-09 (como lo puede escribir Claude al armar la URL)", () => {
    expect(findIdentifiers("cpf=123456789-09").map((m) => m.kind)).toEqual(["cpf_br"]);
  });
});
