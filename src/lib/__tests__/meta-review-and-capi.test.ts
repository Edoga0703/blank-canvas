import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildHashedUserDataFromCard } from "../meta-capi.server";
import { metaWhatsAppProvider } from "../messaging/providers/meta-whatsapp.server";
import { buildAuthUrl } from "../meta-oauth.server";
import { betaConfig } from "@/config/beta";

describe("Meta App Review, CAPI & Coexistence safeguards", () => {
  describe("buildHashedUserDataFromCard", () => {
    const sampleCard = {
      id: "card-123",
      numero: "584121234567",
      email: "lead@example.com",
      nome: "Maria Perez",
      fbclid: "IwAR1234567890",
      primeiro_contato_em: "2026-12-25T10:00:00Z",
      campos_extras: {
        browser_tracking: {
          fbc: "fb.1.1700000000.IwAR1234567890",
          fbp: "fb.1.1700000000.987654321",
          client_ip: "203.0.113.10",
          client_user_agent: "Mozilla/5.0",
        },
      },
    };

    it("strips web-only fields when excludeWebFields is true (business_messaging)", async () => {
      const data = await buildHashedUserDataFromCard(sampleCard, {
        skipPhoneHash: true,
        excludeWebFields: true,
      });

      expect(data.ph).toBeUndefined();
      expect(data.fbc).toBeUndefined();
      expect(data.fbp).toBeUndefined();
      expect(data.client_ip_address).toBeUndefined();
      expect(data.client_user_agent).toBeUndefined();
      expect(data.em).toHaveLength(1);
      expect(data.fn).toHaveLength(1);
      expect(data.ln).toHaveLength(1);
      expect(data.external_id).toHaveLength(1);
    });

    it("preserves web tracking fields when excludeWebFields is not set (website)", async () => {
      const data = await buildHashedUserDataFromCard(sampleCard);

      expect(data.ph).toHaveLength(1);
      expect(data.fbc).toBe("fb.1.1700000000.IwAR1234567890");
      expect(data.fbp).toBe("fb.1.1700000000.987654321");
      expect(data.client_ip_address).toBe("203.0.113.10");
      expect(data.client_user_agent).toBe("Mozilla/5.0");
    });
  });

  describe("metaWhatsAppProvider.normalizeEvent", () => {
    it("skips reaction, edit, and revoke messages in live messages and echoes", async () => {
      const events = await metaWhatsAppProvider.normalizeEvent({
        field: "messages",
        value: {
          metadata: { phone_number_id: "100200300" },
          contacts: [{ wa_id: "584121234567", profile: { name: "Cliente" } }],
          messages: [
            { id: "wamid.react1", from: "584121234567", timestamp: "1735100000", type: "reaction", reaction: { message_id: "wamid.orig", emoji: "👍" } },
            { id: "wamid.edit1", from: "584121234567", timestamp: "1735100001", type: "edit", edit: { original_message_id: "wamid.orig", message: { text: { body: "Corregido" } } } },
            { id: "wamid.rev1", from: "584121234567", timestamp: "1735100002", type: "revoke", revoke: { original_message_id: "wamid.orig" } },
            { id: "wamid.txt1", from: "584121234567", timestamp: "1735100003", type: "text", text: { body: "Hola!" } },
          ],
        },
      });

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: "message",
        externalMessageId: "wamid.txt1",
        direction: "incoming",
        text: "Hola!",
      });
    });

    it("normalizes smb_message_echoes as outgoing phone messages and ignores echo reactions", async () => {
      const events = await metaWhatsAppProvider.normalizeEvent({
        field: "smb_message_echoes",
        value: {
          metadata: { phone_number_id: "100200300" },
          message_echoes: [
            { id: "wamid.echo_r", to: "584121234567", timestamp: "1735100010", type: "reaction", reaction: { message_id: "wamid.txt1", emoji: "❤️" } },
            { id: "wamid.echo_1", to: "584121234567", timestamp: "1735100011", type: "text", text: { body: "Te respondo desde el teléfono" } },
          ],
        },
      });

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: "message",
        externalMessageId: "wamid.echo_1",
        direction: "outgoing",
        author: "phone",
        text: "Te respondo desde el teléfono",
      });
    });
  });

  describe("Meta OAuth scopes & Web Bridge default visibility", () => {
    const prevAppId = process.env.META_APP_ID;
    const prevConfigId = process.env.META_LOGIN_CONFIG_ID;

    beforeEach(() => {
      process.env.META_APP_ID = "1234567890";
      delete process.env.META_LOGIN_CONFIG_ID;
    });

    afterEach(() => {
      if (prevAppId === undefined) delete process.env.META_APP_ID;
      else process.env.META_APP_ID = prevAppId;
      if (prevConfigId === undefined) delete process.env.META_LOGIN_CONFIG_ID;
      else process.env.META_LOGIN_CONFIG_ID = prevConfigId;
    });

    it("requests pages_read_user_content and omits unused ads_read/ads_management", () => {
      const authUrl = new URL(buildAuthUrl("https://capiconversa.com", "state-123"));
      const scopes = (authUrl.searchParams.get("scope") || "").split(",");

      expect(scopes).toContain("pages_read_user_content");
      expect(scopes).not.toContain("ads_read");
      expect(scopes).not.toContain("ads_management");
    });

    it("hides unofficial WhatsApp onboarding UI by default during Meta App Review", () => {
      expect(betaConfig.unofficialWhatsAppEnabled).toBe(false);
    });
  });
});
