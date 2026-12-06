// @vitest-environment node
import { describe, expect, it } from "vitest";
import { diffFindings, normalizeArticle, passageGone, sameFinding } from "../changes";

const prev = [
    { id: "p1", title: "Falta la evaluación de impacto (EIPD) del sistema de triaje", article: "Art. 35 RGPD", evidence: "El sistema de triaje prioriza a los pacientes de forma automática." },
    { id: "p2", title: "Aviso de privacidad sin mencionar el uso de IA", article: "Art. 13 RGPD", evidence: "Tratamos sus datos para prestarle el servicio solicitado." },
    { id: "p3", title: "No se documenta la supervisión humana", article: "Art. 14 EU AI Act", evidence: "Las decisiones del sistema se aplican directamente." },
];
// The new version rewrote the privacy notice and the oversight clause; the triage sentence stays.
const NEW_TEXT = "El sistema de triaje prioriza a los pacientes de forma automática. Informamos de que usamos un sistema de IA para priorizar las citas. Una enfermera revisa cada decisión del sistema antes de aplicarla.";

describe("patrol change detection", () => {
    it("reads the same citation written differently", () => {
        expect(normalizeArticle("Art. 13 RGPD")).toBe(normalizeArticle("Artículo 13 del RGPD"));
        expect(normalizeArticle("N/A")).toBe("");
        expect(normalizeArticle("Art. 13 RGPD")).not.toBe(normalizeArticle("Art. 14 RGPD"));
    });

    it("matches a reworded title with the same article, not a different article", () => {
        expect(sameFinding(prev[0], { title: "No existe EIPD para el sistema de triaje", article: "Artículo 35 RGPD" })).toBe(true);
        expect(sameFinding(prev[0], { title: "No existe EIPD para el sistema de triaje", article: "Art. 36 RGPD" })).toBe(false);
    });

    it("keeps what is still there, inserts what is new, resolves what is gone", () => {
        const next = [
            { title: "No existe EIPD para el sistema de triaje", article: "Art. 35 RGPD" },
            { title: "Los registros no se conservan seis meses", article: "Art. 26 EU AI Act" },
        ];
        const d = diffFindings(prev, next, { completeRead: true, newText: NEW_TEXT });
        expect(d.kept.map((k) => k.id)).toEqual(["p1"]);
        expect(d.added.map((a) => a.article)).toEqual(["Art. 26 EU AI Act"]);
        expect(d.resolved.map((r) => r.id).sort()).toEqual(["p2", "p3"]);
    });

    it("a finding the model simply did not repeat stays open while its passage is still there", () => {
        // Validated live: v2 "resolved" a DPIA finding it never addressed. The quoted sentence is still in the text.
        const d = diffFindings([prev[0]], [], { completeRead: true, newText: NEW_TEXT });
        expect(d.resolved).toEqual([]);
        expect(d.unconfirmed.map((u) => u.id)).toEqual(["p1"]);
    });

    it("a finding without a quote (a reported absence) never closes on its own", () => {
        expect(passageGone({ id: "x", title: "No hay registro de formación", article: "Art. 4 EU AI Act", evidence: null }, NEW_TEXT)).toBe(false);
        expect(passageGone({ id: "x", title: "t", article: "a", evidence: "Tratamos sus datos para prestarle el servicio solicitado." }, undefined)).toBe(false);
    });

    it("never resolves anything after a partial read", () => {
        const d = diffFindings(prev, [], { completeRead: false });
        expect(d.resolved).toEqual([]);
    });

    it("one previous finding matches at most one new finding", () => {
        const d = diffFindings([prev[1]], [
            { title: "Aviso de privacidad sin mencionar uso de IA", article: "Art. 13 RGPD" },
            { title: "Aviso de privacidad no menciona la IA", article: "Art. 13 RGPD" },
        ], { completeRead: true });
        expect(d.kept).toHaveLength(1);
        expect(d.added).toHaveLength(1);
    });
});
