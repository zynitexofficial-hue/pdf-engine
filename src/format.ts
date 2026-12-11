/**
 * Typed builders for {{placeholders}}. Each returns the same string you would write by hand, e.g.
 * currency("grand", "EUR", 2) === "{{grand | currency:EUR:2}}", but formatter names, currency codes and
 * argument types are checked by TypeScript.
 */

/** ISO 4217 codes that Intl supports (from Intl.supportedValuesOf("currency")). */
export type CurrencyCode =
  | "AED"
  | "AFN"
  | "ALL"
  | "AMD"
  | "ANG"
  | "AOA"
  | "ARS"
  | "AUD"
  | "AWG"
  | "AZN"
  | "BAM"
  | "BBD"
  | "BDT"
  | "BGN"
  | "BHD"
  | "BIF"
  | "BMD"
  | "BND"
  | "BOB"
  | "BRL"
  | "BSD"
  | "BTN"
  | "BWP"
  | "BYN"
  | "BZD"
  | "CAD"
  | "CDF"
  | "CHF"
  | "CLP"
  | "CNY"
  | "COP"
  | "CRC"
  | "CUC"
  | "CUP"
  | "CVE"
  | "CZK"
  | "DJF"
  | "DKK"
  | "DOP"
  | "DZD"
  | "EGP"
  | "ERN"
  | "ETB"
  | "EUR"
  | "FJD"
  | "FKP"
  | "GBP"
  | "GEL"
  | "GHS"
  | "GIP"
  | "GMD"
  | "GNF"
  | "GTQ"
  | "GYD"
  | "HKD"
  | "HNL"
  | "HRK"
  | "HTG"
  | "HUF"
  | "IDR"
  | "ILS"
  | "INR"
  | "IQD"
  | "IRR"
  | "ISK"
  | "JMD"
  | "JOD"
  | "JPY"
  | "KES"
  | "KGS"
  | "KHR"
  | "KMF"
  | "KPW"
  | "KRW"
  | "KWD"
  | "KYD"
  | "KZT"
  | "LAK"
  | "LBP"
  | "LKR"
  | "LRD"
  | "LSL"
  | "LYD"
  | "MAD"
  | "MDL"
  | "MGA"
  | "MKD"
  | "MMK"
  | "MNT"
  | "MOP"
  | "MRU"
  | "MUR"
  | "MVR"
  | "MWK"
  | "MXN"
  | "MYR"
  | "MZN"
  | "NAD"
  | "NGN"
  | "NIO"
  | "NOK"
  | "NPR"
  | "NZD"
  | "OMR"
  | "PAB"
  | "PEN"
  | "PGK"
  | "PHP"
  | "PKR"
  | "PLN"
  | "PYG"
  | "QAR"
  | "RON"
  | "RSD"
  | "RUB"
  | "RWF"
  | "SAR"
  | "SBD"
  | "SCR"
  | "SDG"
  | "SEK"
  | "SGD"
  | "SHP"
  | "SLE"
  | "SLL"
  | "SOS"
  | "SRD"
  | "SSP"
  | "STN"
  | "SVC"
  | "SYP"
  | "SZL"
  | "THB"
  | "TJS"
  | "TMT"
  | "TND"
  | "TOP"
  | "TRY"
  | "TTD"
  | "TWD"
  | "TZS"
  | "UAH"
  | "UGX"
  | "USD"
  | "UYU"
  | "UZS"
  | "VES"
  | "VND"
  | "VUV"
  | "WST"
  | "XAF"
  | "XCD"
  | "XCG"
  | "XDR"
  | "XOF"
  | "XPF"
  | "XSU"
  | "YER"
  | "ZAR"
  | "ZMW"
  | "ZWG"
  | "ZWL";

export type DateStyle = "full" | "long" | "medium" | "short";
type Arg = string | number;

function arg(a: Arg): string {
  const s = String(a);
  if (/[{}]/.test(s)) throw new Error(`Formatter argument cannot contain { or }: ${s}`);
  if (!/[:|'"\s]/.test(s)) return s;
  if (s.includes("'")) {
    if (s.includes('"')) throw new Error(`Formatter argument cannot contain both quote characters: ${s}`);
    return `"${s}"`;
  }
  return `'${s}'`;
}

/** {{path | name:arg:arg}}; trailing undefined arguments are dropped. */
function build(path: string, name?: string, ...args: (Arg | undefined)[]): string {
  if (!/^(this|\.|[\w$]+(\.[\w$]+|\[\d+\])*)$/.test(path)) throw new Error(`Invalid data path "${path}"`);
  while (args.length && args.at(-1) === undefined) args.pop();
  if (args.includes(undefined)) throw new Error(`${name}: an argument before the last one is missing`);
  return `{{${path}${name ? ` | ${[name, ...(args as Arg[]).map(arg)].join(":")}` : ""}}}`;
}

/** The value as is: field("customer.name") → {{customer.name}} */
export const field = (path: string) => build(path);
/** 1234.5 → "1,234.50" with decimals 2 */
export const number = (path: string, decimals?: number) => build(path, "number", decimals);
/** "narrow" (default) shows ₹ $ ₦; "symbol" US$; "code" USD; "name" US dollars */
export const currency = (
  path: string,
  code: CurrencyCode,
  decimals?: number,
  display?: "narrow" | "symbol" | "code" | "name",
) => build(path, "currency", code, decimals ?? (display ? "" : undefined), display);
/** 0.25 → "25%" */
export const percent = (path: string, decimals?: number) => build(path, "percent", decimals);
export const date = (path: string, style?: DateStyle) => build(path, "date", style);
export const time = (path: string, style?: DateStyle) => build(path, "time", style);
export const datetime = (path: string, dateStyle?: DateStyle, timeStyle?: DateStyle) =>
  build(path, "datetime", dateStyle ?? (timeStyle ? "medium" : undefined), timeStyle);
export const upper = (path: string) => build(path, "upper");
export const lower = (path: string) => build(path, "lower");
export const title = (path: string) => build(path, "title");
export const trim = (path: string) => build(path, "trim");
export const truncate = (path: string, length: number, ending?: string) =>
  build(path, "truncate", length, ending);
/** Shown when the value is missing, null or empty. */
export const fallback = (path: string, value: string) => build(path, "default", value);
export const pad = (path: string, length: number, char?: string) => build(path, "pad", length, char);
export const join = (path: string, separator?: string) => build(path, "join", separator);
export const yesno = (path: string, yes?: string, no?: string) =>
  build(path, "yesno", yes ?? (no ? "Yes" : undefined), no);
