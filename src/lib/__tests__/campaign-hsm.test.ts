import { describe, expect, it } from "vitest";
import {
  buildCampaignHsmComponents,
  extractTemplateVariableIndices,
  looksLikeUnmatchedHsmIntent,
  matchApprovedHsmTemplate,
  renderCampaignHsmPreview,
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

  it("extrae índices únicos y ordenados de variables {{1}}..{{n}}", () => {
    expect(extractTemplateVariableIndices("Hola {{2}}, gracias {{1}} por {{2}} y {{3}}")).toEqual([1, 2, 3]);
    expect(extractTemplateVariableIndices("Sin variables")).toEqual([]);
  });

  it("aplica hsmVariables explícitas, header_format VIDEO/DOCUMENT y botones URL dinámicos (campo valor y url)", () => {
    const richTpl: ApprovedHsmTemplate = {
      id: "tpl-rich-1",
      nome: "pedido_video_url",
      idioma: "es",
      instance_id: "inst-1",
      header_tipo: "MEDIA",
      header_format: "VIDEO",
      corpo: "Hola {{1}}, tu pedido {{2}} va en camino.",
      botoes: [
        { type: "QUICK_REPLY", texto: "Gracias" },
        { type: "URL", texto: "Rastrear", valor: "https://shop.capiconversa.com/track/{{1}}", example: ["ORD-000"] },
      ],
    };

    const components = buildCampaignHsmComponents({
      template: richTpl,
      hsmVariables: {
        "1": "{{nombre}}",
        "2": "ORD-991",
        button_1: "ORD-991-{{telefono}}",
      },
      contactName: "Lucía",
      contactPhone: "584141112233",
      mediaUrl: "https://media.capiconversa.com/signed/no-extension",
    });

    expect(components).toEqual([
      {
        type: "header",
        parameters: [{ type: "video", video: { link: "https://media.capiconversa.com/signed/no-extension" } }],
      },
      {
        type: "body",
        parameters: [
          { type: "text", text: "Lucía" },
          { type: "text", text: "ORD-991" },
        ],
      },
      {
        type: "button",
        sub_type: "url",
        index: "1",
        parameters: [{ type: "text", text: "ORD-991-584141112233" }],
      },
    ]);

    const preview = renderCampaignHsmPreview({
      template: richTpl,
      hsmVariables: { "1": "{{nombre}}", "2": "ORD-991" },
      contactName: "Lucía",
      contactPhone: "584141112233",
    });
    expect(preview).toBe("Hola Lucía, tu pedido ORD-991 va en camino.");
  });

  it("resuelve header_1 en encabezado TEXT con variable", () => {
    const textHeaderTpl: ApprovedHsmTemplate = {
      nome: "aviso_vip",
      idioma: "es",
      header_tipo: "TEXT",
      header_format: "TEXT",
      header_conteudo: "Oferta para {{1}}",
      corpo: "Aprovecha {{1}} hoy mismo.",
    };
    const components = buildCampaignHsmComponents({
      template: textHeaderTpl,
      hsmVariables: { header_1: "{{nombre}}", "1": "25% OFF" },
      contactName: "Diego",
      contactPhone: "584129998877",
    });
    expect(components).toEqual([
      { type: "header", parameters: [{ type: "text", text: "Diego" }] },
      { type: "body", parameters: [{ type: "text", text: "25% OFF" }] },
    ]);
  });
});
