import React from 'react';
import { BookOpen, CheckCircle2, ShieldCheck, Terminal, Wrench } from 'lucide-react';

export const HelpPage: React.FC = () => (
  <div className="space-y-6 max-w-4xl">
    <div className="hk-card p-6 space-y-3">
      <div className="flex items-center gap-2 text-[#075E54] dark:text-[#25D366] font-semibold">
        <BookOpen className="w-5 h-5" />
        <h2>Getting Started with HK Connect</h2>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        HK Connect runs 100% locally on Windows 10/11 using a FastAPI backend, SQLite database, and a dedicated Google Chrome
        profile pointing to the official WhatsApp Web interface. No Meta Cloud API, paid subscription, or external hosting is used.
      </p>
      <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
        <li>Download the sample Excel template on the <strong>Contacts</strong> page and keep the Phone column formatted as Text.</li>
        <li>Import your opted-in contacts with documented consent status and consent source.</li>
        <li>Create or refine reusable templates in <strong>Message Templates</strong> using <code>{'{{name}}'}</code>, <code>{'{{phone}}'}</code>, <code>{'{{company}}'}</code>, and <code>{'{{city}}'}</code>.</li>
        <li>Launch the <strong>5-Step Campaign Wizard</strong> to automatically split contacts into day-wise locked batches (e.g., 1,000 ÷ 70 = 15 batches).</li>
        <li>Connect your WhatsApp account via standard QR login on the <strong>WhatsApp Connection</strong> page.</li>
        <li>Process today's batch contact-by-contact, reviewing and pressing Send manually in WhatsApp Web, then recording the confirmed outcome.</li>
      </ol>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="hk-card p-5 space-y-2.5">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <ShieldCheck className="w-4 h-4 text-[#128C7E]" />
          Compliance & Limitations
        </div>
        <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-disc pl-4">
          <li>Only contacts with explicit documented opt-in consent can enter campaigns.</li>
          <li>Automated bulk sending without human confirmation is intentionally unsupported.</li>
          <li>Prepared or opened WhatsApp Web URLs are never marked as sent automatically.</li>
          <li>Uncertain outcomes (<code>Needs Review</code>) are never automatically retried.</li>
          <li>Daily limits are internal workload controls, not guarantees against WhatsApp restrictions.</li>
        </ul>
      </div>

      <div className="hk-card p-5 space-y-2.5">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Terminal className="w-4 h-4 text-[#128C7E]" />
          Windows Startup Scripts
        </div>
        <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
          <li><code>setup.bat</code> — Creates Python venv, installs backend & frontend packages, builds React UI, initializes SQLite.</li>
          <li><code>start.bat</code> — Starts HK Connect locally on <code>http://localhost:8000</code> and opens your browser.</li>
          <li><code>stop.bat</code> — Gracefully stops the running local HK Connect server.</li>
        </ul>
      </div>
    </div>

    <div className="hk-card p-5 space-y-3">
      <div className="flex items-center gap-2 font-semibold text-sm">
        <Wrench className="w-4 h-4 text-[#128C7E]" />
        Troubleshooting Guide
      </div>
      <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
        <div>
          <strong>Chrome not detected:</strong> Install Google Chrome or set <code>CHROME_EXECUTABLE_PATH</code> in <code>.env</code>.
        </div>
        <div>
          <strong>Phone numbers look like 9.1987E+11:</strong> Format the Phone column in Excel as <em>Text</em> before saving your spreadsheet.
        </div>
        <div>
          <strong>Future batch locked:</strong> Batches cannot start before their planned calendar date in your configured timezone (default <code>Asia/Kolkata</code>).
        </div>
        <div>
          <strong>Recovery after closing the app:</strong> Reopen HK Connect — all completed/confirmed records remain saved, and remaining pending contacts resume safely without duplication.
        </div>
      </div>
    </div>

    <div className="hk-card p-4 flex items-center gap-2.5 text-xs text-slate-500">
      <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />
      <span>All personal contact data, logs, and browser sessions stay strictly local on this Windows PC (bound to 127.0.0.1).</span>
    </div>
  </div>
);
