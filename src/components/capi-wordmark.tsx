import capiconversaLogo from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";

/** Official CapiConversa identity for public pages. */
export function CapiWordmark() {
  return (
    <img
      src={capiconversaLogo.url}
      alt="CapiConversa"
      width={205}
      height={74}
      style={{ display: "block", width: "clamp(150px, 15vw, 205px)", height: "auto" }}
    />
  );
}
