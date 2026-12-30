import { useState } from "react";
import { Eye, EyeOff, RefreshCw, Check } from "lucide-react";
const groups = [
  "ABCDEFGHJKLMNPQRSTUVWXYZ",
  "abcdefghijkmnopqrstuvwxyz",
  "23456789",
  "!@#%*+-_?",
];
function draw(n: number) {
  const array = new Uint32Array(1);
  do {
    crypto.getRandomValues(array);
  } while (array[0] >= 4294967296 - (4294967296 % n));
  return array[0] % n;
}
function generate() {
  const result = Array.from({ length: 18 }, (_, i) => {
    const pool = groups[i] || groups.join("");
    return pool[draw(pool.length)];
  });
  for (let i = result.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.join("");
}
export function PasswordField({ name = "password", label = "Password" }) {
  const [value, set] = useState(""),
    [visible, show] = useState(false);
  const rules: [string, boolean][] = [
    ["12–72 characters", value.length >= 12 && value.length <= 72],
    ["Uppercase", /[A-Z]/.test(value)],
    ["Lowercase", /[a-z]/.test(value)],
    ["Number", /\d/.test(value)],
    ["Symbol", /[^A-Za-z0-9\s]/.test(value)],
    ["No spaces · ASCII", /^[!-~]+$/.test(value)],
  ];
  return (
    <div className="space-y-2">
      <div className="row justify-between">
        <label htmlFor={name}>{label}</label>
        <button
          className="row text-xs accent"
          type="button"
          onClick={() => {
            set(generate());
            show(true);
          }}
        >
          <RefreshCw size={13} />
          Generate
        </button>
      </div>
      <div className="relative">
        <input
          autoComplete="new-password"
          required
          className="hk-input pr-10"
          id={name}
          name={name}
          type={visible ? "text" : "password"}
          minLength={12}
          maxLength={72}
          value={value}
          onChange={(e) => set(e.target.value)}
          pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])[!-~]{12,72}"
          title="Meet all listed password requirements"
        />
        <button
          type="button"
          className="icon absolute right-1 top-1"
          aria-label="Show or hide password"
          onClick={() => show(!visible)}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      <div className="flex gap-2 flex-wrap text-xs" aria-live="polite">
        {rules.map(([text, ok]) => (
          <span className={ok ? "accent" : "muted"} key={text}>
            {ok ? <Check size={13} className="inline" /> : "○ "} {text}
          </span>
        ))}
      </div>
    </div>
  );
}
