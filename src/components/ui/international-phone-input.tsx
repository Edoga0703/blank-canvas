import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type PhoneCountryOption = {
  code: string;
  label: string;
  flag: string;
  placeholder: string;
};

export const PHONE_COUNTRIES: readonly PhoneCountryOption[] = [
  { code: "", label: "Internacional", flag: "🌐", placeholder: "+58 412 123 4567" },
  { code: "58", label: "Venezuela (+58)", flag: "🇻🇪", placeholder: "412 123 4567" },
  { code: "57", label: "Colombia (+57)", flag: "🇨🇴", placeholder: "300 123 4567" },
  { code: "52", label: "México (+52)", flag: "🇲🇽", placeholder: "55 1234 5678" },
  { code: "1", label: "USA / Canadá (+1)", flag: "🇺🇸", placeholder: "305 555 0123" },
  { code: "54", label: "Argentina (+54)", flag: "🇦🇷", placeholder: "11 1234 5678" },
  { code: "56", label: "Chile (+56)", flag: "🇨🇱", placeholder: "9 1234 5678" },
  { code: "51", label: "Perú (+51)", flag: "🇵🇪", placeholder: "999 123 456" },
  { code: "593", label: "Ecuador (+593)", flag: "🇪🇨", placeholder: "99 123 4567" },
  { code: "507", label: "Panamá (+507)", flag: "🇵🇦", placeholder: "6123 4567" },
  { code: "506", label: "Costa Rica (+506)", flag: "🇨🇷", placeholder: "8312 3456" },
  { code: "598", label: "Uruguay (+598)", flag: "🇺🇾", placeholder: "99 123 456" },
  { code: "595", label: "Paraguay (+595)", flag: "🇵🇾", placeholder: "981 123 456" },
  { code: "591", label: "Bolivia (+591)", flag: "🇧🇴", placeholder: "7123 4567" },
  { code: "502", label: "Guatemala (+502)", flag: "🇬🇹", placeholder: "5123 4567" },
  { code: "503", label: "El Salvador (+503)", flag: "🇸🇻", placeholder: "7123 4567" },
  { code: "504", label: "Honduras (+504)", flag: "🇭🇳", placeholder: "9123 4567" },
  { code: "505", label: "Nicaragua (+505)", flag: "🇳🇮", placeholder: "8123 4567" },
  { code: "34", label: "España (+34)", flag: "🇪🇸", placeholder: "612 345 678" },
  { code: "55", label: "Brasil (+55)", flag: "🇧🇷", placeholder: "11 91234-5678" },
] as const;

const KNOWN_CODES_DESC = [...PHONE_COUNTRIES]
  .filter((c) => c.code.length > 0)
  .sort((a, b) => b.code.length - a.code.length);

function splitPhoneValue(raw: string): { code: string; local: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { code: "", local: "" };

  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+") || digits.length >= 11) {
    const matched = KNOWN_CODES_DESC.find((c) => {
      if (!digits.startsWith(c.code)) return false;
      const rest = digits.slice(c.code.length);
      return trimmed.startsWith(`+${c.code}`) || rest.length >= 7;
    });
    if (matched && trimmed.startsWith(`+${matched.code}`)) {
      const restRaw = trimmed.slice(matched.code.length + 1).trimStart();
      return { code: matched.code, local: restRaw };
    }
  }
  return { code: "", local: trimmed };
}

/**
 * Input telefónico internacional E.164 sin recorte a 11 dígitos.
 * Por defecto permite escribir cualquier prefijo (`+código número`) o seleccionar un país.
 */
export function InternationalPhoneInput({
  id,
  value,
  onChange,
  required,
  className,
  autoComplete = "tel",
  placeholder,
}: {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  required?: boolean;
  className?: string;
  autoComplete?: string;
  placeholder?: string;
}) {
  const { code, local } = useMemo(() => splitPhoneValue(value), [value]);
  const selectedMeta = useMemo(
    () => PHONE_COUNTRIES.find((c) => c.code === code) ?? PHONE_COUNTRIES[0],
    [code],
  );

  function handleCountryChange(nextCode: string) {
    if (!nextCode) {
      const cleanDigits = local.replace(/\D/g, "").slice(0, 15);
      onChange(cleanDigits ? `+${cleanDigits}` : "");
      return;
    }
    const cleanLocal = local.replace(/\D/g, "").slice(0, 13);
    onChange(cleanLocal ? `+${nextCode} ${cleanLocal}` : `+${nextCode} `);
  }

  function handleNumberChange(rawInput: string) {
    if (code) {
      // Mantiene solo dígitos locales cuando ya hay un prefijo seleccionado
      const cleaned = rawInput.replace(/[^\d\s()-]/g, "");
      const digitsOnly = cleaned.replace(/\D/g, "").slice(0, 13);
      if (!digitsOnly && !cleaned.trim()) {
        onChange(`+${code} `);
        return;
      }
      // Si pegaron el número completo con el código de país repetido, lo limpia
      const normalizedLocal =
        digitsOnly.startsWith(code) && digitsOnly.length > code.length + 7
          ? digitsOnly.slice(code.length)
          : cleaned;
      onChange(`+${code} ${normalizedLocal.trimStart()}`);
      return;
    }

    // Modo general (+código libre o número internacional E.164 hasta 15 dígitos)
    const hasPlus = rawInput.trimStart().startsWith("+");
    const digits = rawInput.replace(/\D/g, "").slice(0, 15);
    if (!digits) {
      onChange(hasPlus ? "+" : "");
      return;
    }
    // Conserva espacios/guiones legibles pero limita dígitos a 15 (estándar E.164)
    let digitCount = 0;
    let formatted = "";
    for (const ch of rawInput) {
      if (ch === "+" && formatted.length === 0) {
        formatted += ch;
      } else if (/\d/.test(ch)) {
        if (digitCount < 15) {
          formatted += ch;
          digitCount++;
        }
      } else if (/[\s()-]/.test(ch)) {
        formatted += ch;
      }
    }
    onChange(formatted);
  }

  return (
    <div className={cn("flex items-center gap-1.5 w-full", className)}>
      <select
        aria-label="Country code"
        value={code}
        onChange={(e) => handleCountryChange(e.target.value)}
        className="h-11 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring shrink-0 max-w-[112px]"
      >
        {PHONE_COUNTRIES.map((c) => (
          <option key={c.code || "intl"} value={c.code}>
            {c.flag} {c.code ? `+${c.code}` : "INTL"}
          </option>
        ))}
      </select>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        value={code ? local : value}
        onChange={(e) => handleNumberChange(e.target.value)}
        required={required}
        placeholder={placeholder || selectedMeta.placeholder}
        className="h-11 flex-1"
        autoComplete={autoComplete}
      />
    </div>
  );
}
