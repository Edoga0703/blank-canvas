/**
 * Configuración de proveedores y canales de Capiversa.
 *
 * Durante la fase SaaS multicanal, D-API es el proveedor unificado de WhatsApp
 * (soportando tanto QR Code / Pairing de 8 dígitos como API Oficial Meta Cloud API).
 */
const envMetaChannels = import.meta.env.VITE_META_CHANNELS_ENABLED;
const envUnofficialWa = import.meta.env.VITE_SHOW_UNOFFICIAL_WA;

export const betaConfig = {
  // Instagram Direct y Messenger son canales independientes del proveedor de WhatsApp
  metaChannelsEnabled: envMetaChannels == null ? true : envMetaChannels !== "false",
  // Oculto por defecto durante Meta App Review; activar con VITE_SHOW_UNOFFICIAL_WA=true si se requiere
  unofficialWhatsAppEnabled: envUnofficialWa === "true",
  activeWhatsAppProvider: "dapi" as const,
};
