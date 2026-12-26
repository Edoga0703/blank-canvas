import { describe, expect, it } from "vitest";
import {
  buildCampaignHsmComponents,
  looksLikeUnmatchedHsmIntent,
  matchApprovedHsmTemplate,
  type ApprovedHsmTemplate,
} from "../campaign-hsm";

describe("campaign-hsm multi-variable templates & safe fallback", () => {
  const templates: ApprovedHsmTemplate[] = [
    {
      nome: "promo_multi_var",
      idioma: "es",
      instance_id: "inst-1",
      corpo: "Hola {{1}}, tienes un {{2}} de descuento válido hasta {{3}}.",
      header_tipo: "NONE",
      variaveis: { "1": "Cliente", "2": "20%", "3": "domingo" },
    },
    {
      nome: "promo_con_imagen",
      idioma: "es",
      instance_id: null,
      corpo: "Hola {{1}}, mira nuestro catálogo {{2}}",
      header_tipo: "MEDIA",
      header_conteudo: "https://media.capiconversa.com/promo.jpg",
      variaveis: { "1": "Amigo", "2": "Navidad" },
    },
  ];

  it("construye TODOS los parámetros {{1}}..{{3}} desde variaveis sin disparar #132000", () => {
    const matched = matchApprovedHsmTemplate(
      "Hola {{1}}, tienes un {{2}} de descuento válido hasta {{3}}.",
      templates,
      "inst-1",
    );
    expect(matched?.template.nome).toBe("promo_multi_var");

    const components = buildCampaignHsmComponents({
      template: matched!.template,
      capturedValues: matched!.capturedValues,
      contactName: "María",
      contactPhone: "584141234567",
    });

    expect(components).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", text: "María" },
          { type: "text", text: "20%" },
          { type: "text", text: "domingo" },
        ],
      },
    ]);
  });

  it("extrae valores editados por el usuario sobre el cuerpo HSM y resuelve {{nombre}}", () => {
    const matched = matchApprovedHsmTemplate(
      "Hola {{nombre}}, tienes un 35% de descuento válido hasta el 31 de diciembre.",
      templates,
      "inst-1",
    );
    expect(matched?.template.nome).toBe("promo_multi_var");

    const components = buildCampaignHsmComponents({
      template: matched!.template,
      capturedValues: matched!.capturedValues,
      contactName: "Carlos",
      contactPhone: "584141234567",
    });

    expect(components).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", text: "Carlos" },
          { type: "text", text: "35%" },
          { type: "text", text: "el 31 de diciembre" },
        ],
      },
    ]);
  });

  it("soporta sintaxis nombre|param1|param2 y header MEDIA de plantilla compartida", () => {
    const matched = matchApprovedHsmTemplate(
      "promo_con_imagen|{{nombre}}|Verano 2027",
      templates,
      "inst-1",
    );
    expect(matched?.template.nome).toBe("promo_con_imagen");

    const components = buildCampaignHsmComponents({
      template: matched!.template,
      capturedValues: matched!.capturedValues,
      contactName: "Ana",
      contactPhone: "584141234567",
      mediaUrl: "https://media.capiconversa.com/custom.jpg",
      mediaType: "image",
    });

    expect(components).toEqual([
      {
        type: "header",
        parameters: [{ type: "image", image: { link: "https://media.capiconversa.com/custom.jpg" } }],
      },
      {
        type: "body",
        parameters: [
          { type: "text", text: "Ana" },
          { type: "text", text: "Verano 2027" },
        ],
      },
    ]);
  });

  it("tolera saltos de línea CRLF al hacer match del cuerpo HSM", () => {
    const tplWithNewline: ApprovedHsmTemplate[] = [
      {
        nome: "aviso_cita",
        idioma: "es",
        instance_id: "inst-1",
        corpo: "Hola {{1}}\nTu cita está confirmada.",
      },
    ];
    const matched = matchApprovedHsmTemplate("Hola {{1}}\r\nTu cita está confirmada.", tplWithNewline, "inst-1");
    expect(matched?.template.nome).toBe("aviso_cita");
  });

  it("detecta intentos de HSM sin match (slug o {{1}}) para bloquear fallback silencioso a waSendText", () => {
    expect(looksLikeUnmatchedHsmIntent("promo_navidad_2026")).toBe(true);
    expect(looksLikeUnmatchedHsmIntent("promo_navidad|Juan|20%")).toBe(true);
    expect(looksLikeUnmatchedHsmIntent("Hola {{1}}, oferta especial")).toBe(true);
    expect(looksLikeUnmatchedHsmIntent("Hola, ¿cómo estás hoy? Te escribo por tu pedido.")).toBe(false);
  });
});
