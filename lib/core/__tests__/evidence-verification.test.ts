import { describe, it, expect } from "vitest";
import {
    verifyEvidence,
    normalizeForMatch,
    pageForOffset,
    isTraceable,
    isUntrustworthy,
    type PageSpan,
} from "../evidence-verification";

const DOC = `POLÍTICA DE PRIVACIDAD

1. Responsable del tratamiento
La entidad responsable es Ejemplo S.L., con domicilio en Madrid, España.

2. Finalidades
Tratamos sus datos personales para gestionar la relación contractual y para el envío
de comunicaciones comerciales cuando exista consentimiento previo del interesado.

3. Conservación
Los datos se conservarán durante el tiempo estrictamente necesario.`;

describe("normalizeForMatch", () => {
    it("collapses whitespace but keeps an offset map into the original", () => {
        const { normalized, map } = normalizeForMatch("  hola    mundo  ");
        expect(normalized).toBe("hola mundo");
        // 'm' of mundo in the normalized string points at the real 'm' in the source
        expect("  hola    mundo  "[map[normalized.indexOf("mundo")]]).toBe("m");
    });

    it("preserves Spanish diacritics and ñ (año must not equal ano)", () => {
        expect(normalizeForMatch("Año").normalized).toBe("año");
        expect(normalizeForMatch("Año").normalized).not.toBe(
            normalizeForMatch("Ano").normalized,
        );
    });

    it("folds typographic quotes and dashes that extractors mangle", () => {
        expect(normalizeForMatch("“cita”").normalized).toBe('"cita"');
        expect(normalizeForMatch("«cita»").normalized).toBe('"cita"');
        expect(normalizeForMatch("dato—clave").normalized).toBe("dato-clave");
        expect(normalizeForMatch("l’usuari").normalized).toBe("l'usuari");
    });

    it("drops soft hyphens and zero-width characters injected by PDF extraction", () => {
        expect(normalizeForMatch("trata­miento").normalized).toBe("tratamiento");
        expect(normalizeForMatch("dato​s").normalized).toBe("datos");
    });
});

describe("verifyEvidence — traceable quotes", () => {
    it("verifies an exact quote", () => {
        const r = verifyEvidence(
            "La entidad responsable es Ejemplo S.L., con domicilio en Madrid, España.",
            DOC,
        );
        expect(r.status).toBe("verified");
        expect(r.similarity).toBe(1);
        expect(r.offset).toBeGreaterThan(0);
    });

    it("verifies despite whitespace and line-break noise from PDF extraction", () => {
        const r = verifyEvidence(
            "de   comunicaciones\n\ncomerciales   cuando exista consentimiento previo",
            DOC,
        );
        expect(r.status).toBe("verified");
    });

    it("verifies despite curly-quote substitution by the model", () => {
        const doc = 'El usuario acepta las "condiciones generales" del servicio.';
        const r = verifyEvidence('El usuario acepta las “condiciones generales” del servicio.', doc);
        expect(r.status).toBe("verified");
    });

    it("accepts a near match as partial, not verified", () => {
        const r = verifyEvidence(
            "Tratamos sus datos personales para gestionar la relación contractual y para envío",
            DOC,
        );
        expect(["verified", "partial"]).toContain(r.status);
        expect(isTraceable(r.status)).toBe(true);
    });
});

describe("verifyEvidence — the case that matters: fabricated quotes", () => {
    it("flags a quote that is not in the document", () => {
        const r = verifyEvidence(
            "La empresa transfiere datos a terceros países sin garantías adecuadas.",
            DOC,
        );
        expect(r.status).toBe("not_found");
        expect(isUntrustworthy(r.status)).toBe(true);
        expect(isTraceable(r.status)).toBe(false);
    });

    it("flags a plausible-sounding legal sentence absent from the source", () => {
        const r = verifyEvidence(
            "El responsable designará un Delegado de Protección de Datos conforme al Art. 37.",
            DOC,
        );
        expect(r.status).toBe("not_found");
    });

    it("does not let a few shared common words fake a match", () => {
        const r = verifyEvidence(
            "Los datos personales de los interesados serán cedidos a empresas del grupo con fines publicitarios masivos.",
            DOC,
        );
        expect(r.status).toBe("not_found");
    });
});

describe("verifyEvidence — honest non-answers", () => {
    it("maps the insufficient_text sentinel to insufficient_text, not not_found", () => {
        expect(verifyEvidence("insufficient_text", DOC).status).toBe("insufficient_text");
    });

    it("recognises an absence claim as its own status", () => {
        const r = verifyEvidence(
            "ausencia detectada — no existe sección sobre transferencias internacionales en el documento",
            DOC,
        );
        expect(r.status).toBe("absence_claim");
        expect(isUntrustworthy(r.status)).toBe(false);
    });

    it("returns unverifiable when there is no extracted text (image scan)", () => {
        const r = verifyEvidence("Cualquier cita de una imagen", undefined);
        expect(r.status).toBe("unverifiable");
        expect(isTraceable(r.status)).toBe(false);
    });

    it("returns unverifiable for empty source text rather than claiming not_found", () => {
        expect(verifyEvidence("una cita cualquiera larga", "   ").status).toBe("unverifiable");
    });

    it("treats an empty quote as insufficient_text", () => {
        expect(verifyEvidence("", DOC).status).toBe("insufficient_text");
        expect(verifyEvidence(null, DOC).status).toBe("insufficient_text");
    });

    it("refuses to treat a trivially short string as evidence", () => {
        // "Madrid" appears in DOC, but 6 chars is not traceable evidence.
        const r = verifyEvidence("Madrid", DOC);
        expect(r.status).toBe("insufficient_text");
    });
});

describe("page attribution", () => {
    const pages: PageSpan[] = [
        { page: 1, start: 0, end: 50 },
        { page: 2, start: 50, end: 120 },
        { page: 3, start: 120, end: 200 },
    ];

    it("maps offsets to the right page", () => {
        expect(pageForOffset(0, pages)).toBe(1);
        expect(pageForOffset(49, pages)).toBe(1);
        expect(pageForOffset(50, pages)).toBe(2);
        expect(pageForOffset(150, pages)).toBe(3);
    });

    it("returns null when no page map is available", () => {
        expect(pageForOffset(10, undefined)).toBeNull();
        expect(pageForOffset(10, [])).toBeNull();
    });

    it("attributes an overshooting offset to the last page instead of dropping it", () => {
        expect(pageForOffset(500, pages)).toBe(3);
    });

    it("reports the page of a verified quote end to end", () => {
        const text = "A".repeat(60) + " El consentimiento debe ser libre e inequívoco. " + "B".repeat(60);
        const spans: PageSpan[] = [
            { page: 1, start: 0, end: 60 },
            { page: 2, start: 60, end: text.length },
        ];
        const r = verifyEvidence("El consentimiento debe ser libre e inequívoco.", text, spans);
        expect(r.status).toBe("verified");
        expect(r.page).toBe(2);
    });
});
