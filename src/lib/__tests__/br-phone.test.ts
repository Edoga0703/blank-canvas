import { describe, expect, it } from "vitest";
import { isPermanentSendError, parseBrPhone, phoneVariants } from "../br-phone";

describe("br-phone helpers", () => {
  it("generates both 9-digit and 8-digit variants for Brazilian mobiles", () => {
    const with9 = phoneVariants("5585999926859");
    expect(with9).toContain("5585999926859");
    expect(with9).toContain("558599926859");

    const without9 = phoneVariants("558599926859");
    expect(without9).toContain("5585999926859");
    expect(without9).toContain("558599926859");
  });

  it("strips WhatsApp JID suffix and leading zeros", () => {
    const res = phoneVariants("00584121234567@s.whatsapp.net");
    expect(res).toContain("584121234567");
  });

  it("handles Mexico (52/521), Argentina (54/549) and Venezuela (58/580) variants", () => {
    expect(phoneVariants("5215512345678")).toContain("525512345678");
    expect(phoneVariants("5491112345678")).toContain("541112345678");
    expect(phoneVariants("5804121234567")).toContain("584121234567");
  });

  it("validates E.164 bounds in parseBrPhone", () => {
    expect(parseBrPhone("+584121234567").valid).toBe(true);
    expect(parseBrPhone("123").valid).toBe(false);
    expect(parseBrPhone("").valid).toBe(false);
  });

  it("classifies permanent vs transient WhatsApp send errors", () => {
    expect(isPermanentSendError("Number is not on WhatsApp")).toBe(true);
    expect(isPermanentSendError("Destinatário inválido")).toBe(true);
    expect(isPermanentSendError("502 Bad Gateway timeout")).toBe(false);
    expect(isPermanentSendError("")).toBe(false);
  });
});
