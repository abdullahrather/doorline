/** Class names shared by links and buttons, so every action on the site looks the same. */

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-on-primary shadow-sm hover:bg-primary-hover",
  secondary: "border border-line bg-surface text-foreground shadow-sm hover:bg-surface-2",
  ghost: "text-foreground hover:bg-surface-2",
  danger: "border border-line bg-surface text-danger shadow-sm hover:bg-danger-bg",
};

export function buttonClass(variant: Variant = "primary", size: "md" | "sm" = "md"): string {
  const sizes = size === "sm" ? "h-9 px-3 text-sm" : "h-11 px-5";
  return `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60 ${sizes} ${variants[variant]}`;
}

export const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

export const inputClass =
  "w-full rounded-lg border border-input/60 bg-surface px-3 py-2.5 shadow-xs transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-muted hover:border-input focus:border-primary focus:ring-4 focus:ring-primary/15 aria-invalid:border-danger aria-invalid:focus:ring-danger/15";

/** Up to two letters for an avatar: the first and last names' initials. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = [...words[0]][0];
  const last = words.length > 1 ? [...words[words.length - 1]][0] : "";
  return (first + last).toLocaleUpperCase();
}
