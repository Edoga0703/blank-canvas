import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDirectMetaWaToken, metaWaCreateTemplate } from "../meta-whatsapp.server";
import {
  mapMetaTemplateStatus,
  mapMetaTemplateToRow,
  syncSingleMetaTemplateFromWebhook,
} from "../hsm-sync.server";

const mockFetch = vi.fn();

describe("Meta HSM sync, direct token detection, and webhook auto-import", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
  });

  it("identifica tokens directos de Meta Graph API (EAA...) frente a claves D-API", () => {
    expect(isDirectMetaWaToken("EAAR1234567890abcdefghijklmnop")).toBe(true);
    expect(isDirectMetaWaToken("dapi_secret_key_123456")).toBe(false);
    expect(isDirectMetaWaToken("")).toBe(false);
    expect(isDirectMetaWaToken(null)).toBe(false);
  });

  it("mapea correctamente plantillas creadas en Facebook/Meta (header VIDEO, PHONE_NUMBER, ejemplos y estado)", () => {
    const row = mapMetaTemplateToRow(
      {
        id: "99887766",
        name: "promo_lanzamiento",
        language: "es_MX",
        category: "MARKETING",
        status: "APPROVED",
        components: [
          { type: "HEADER", format: "VIDEO" },
          {
            type: "BODY",
            text: "Hola {{1}}, usa el código {{2}}",
            example: { body_text: [["Ana", "BIENVENIDA"]] },
          },
          { type: "FOOTER", text: "Capiconversa" },
          {
            type: "BUTTONS",
            buttons: [
              { type: "PHONE_NUMBER", text: "Llamar", phone_number: "+584141234567" },
              { type: "URL", text: "Ver oferta", url: "https://capiconversa.com/{{1}}", example: ["https://capiconversa.com/vip"] },
            ],
          },
        ],
      },
      "comp-1",
      "inst-1",
      { "2": "OVERRIDE20" },
    );

    expect(row).toMatchObject({
      company_id: "comp-1",
      instance_id: "inst-1",
      nome: "promo_lanzamiento",
      categoria: "MARKETING",
      idioma: "es_MX",
      header_tipo: "MEDIA",
      header_format: "VIDEO",
      corpo: "Hola {{1}}, usa el código {{2}}",
      rodape: "Capiconversa",
      status: "aprovado",
      meta_template_id: "99887766",
      meta_ultimo_erro: null,
      variaveis: { "1": "Ana", "2": "OVERRIDE20" },
    });
    expect(row?.botoes).toEqual([
      { type: "PHONE", texto: "Llamar", valor: "+584141234567" },
      { type: "URL", texto: "Ver oferta", valor: "https://capiconversa.com/{{1}}", example: ["https://capiconversa.com/vip"] },
    ]);
  });

  it("mapea estados de Meta a estados locales", () => {
    expect(mapMetaTemplateStatus("APPROVED")).toBe("aprovado");
    expect(mapMetaTemplateStatus("REJECTED")).toBe("reprovado");
    expect(mapMetaTemplateStatus("DISABLED")).toBe("reprovado");
    expect(mapMetaTemplateStatus("PENDING")).toBe("pendente");
  });

  it("auto-importa en el webhook una plantilla creada directo en Facebook para instancias dapi_official y oficial_meta", async () => {
    const insertedRows: any[] = [];
    const mockDb = {
      from: (table: string) => {
        if (table === "whatsapp_instances") {
          return {
            select: () => ({
              in: () => ({
                eq: async () => ({
                  data: [
                    {
                      id: "inst-dapi-official",
                      company_id: "comp-1",
                      provider: "dapi_official",
                      waba_id: "4562852140608747",
                      instance_token: "EAARvalidMetaGraphToken1234567890",
                    },
                  ],
                }),
              }),
            }),
          };
        }
        if (table === "message_hsm_template") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({ data: [] }),
              }),
            }),
            insert: async (payload: any) => {
              insertedRows.push(payload);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "4130286763780571",
          name: "creada_en_facebook",
          language: "es",
          category: "UTILITY",
          status: "APPROVED",
          components: [{ type: "BODY", text: "Hola {{1}}, tu orden está lista." }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await syncSingleMetaTemplateFromWebhook(mockDb, {
      wabaId: "4562852140608747",
      metaTemplateId: "4130286763780571",
      templateName: "creada_en_facebook",
      language: "es",
      event: "APPROVED",
    });

    expect(res).toEqual({ matchedInstances: 1, upserted: 1, updated: 0, deleted: 0 });
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      company_id: "comp-1",
      instance_id: "inst-dapi-official",
      nome: "creada_en_facebook",
      idioma: "es",
      categoria: "UTILITY",
      status: "aprovado",
      meta_template_id: "4130286763780571",
      corpo: "Hola {{1}}, tu orden está lista.",
    });
  });

  it("actualiza categoría cuando llega template_category_update", async () => {
    const updates: any[] = [];
    const mockDb = {
      from: (table: string) => {
        if (table === "whatsapp_instances") {
          return {
            select: () => ({
              in: () => ({
                eq: async () => ({
                  data: [{ id: "inst-1", company_id: "comp-1", provider: "oficial_meta", waba_id: "w1", instance_token: null }],
                }),
              }),
            }),
          };
        }
        if (table === "message_hsm_template") {
          return {
            update: (patch: any) => {
              updates.push(patch);
              const chain: any = {
                eq: () => chain,
                select: async () => ({ data: [{ id: "row-1" }] }),
              };
              return chain;
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const res = await syncSingleMetaTemplateFromWebhook(mockDb, {
      wabaId: "w1",
      metaTemplateId: "tpl-meta-1",
      templateName: "aviso_pedido",
      language: "es",
      newCategory: "MARKETING",
    });

    expect(res.updated).toBe(1);
    expect(updates[0].categoria).toBe("MARKETING");
  });

  it("propaga error_user_title, error_user_msg y error_subcode reales de Meta en metaWaCreateTemplate", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message: "Invalid parameter",
            code: 100,
            error_subcode: 2388299,
            error_user_title: "Parámetros iniciales o finales no permitidos",
            error_user_msg: "Las variables no pueden estar al inicio o al final del modelo.",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      metaWaCreateTemplate("1779635200120575", "EAARvalidToken123456789012345", {
        name: "qa_bad_edge_var",
        category: "UTILITY",
        language: "es",
        components: [{ type: "BODY", text: "{{1}} hola" }],
      }),
    ).rejects.toThrow(/Las variables no pueden estar al inicio o al final del modelo.*subcode 2388299/);
  });
});
