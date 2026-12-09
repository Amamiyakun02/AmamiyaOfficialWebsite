// Agentic Chat Controller Database Lab: frontend adalah kurir +
// eksekutor. Skema lokal (bukan isi data) dikirim ke backend, AI
// membalas {reply, query}, query dieksekusi di WASM lokal, dan
// error eksekusi dikirim kembali sebagai prompt perbaikan —
// maksimal 3 percobaan total per prompt user.
import { apiUrl } from "@/lib/api";
import { dbManager, truncateResult, type ExecResult } from "./dbManager";

const TOKEN_KEY = "dblab_token";
const MAX_ATTEMPTS = 3;

export type ChatCallbacks = {
  onReply?: (reply: string) => void;
  onQuery?: (query: string, attempt: number) => void;
  onResult?: (result: ExecResult) => void;
  onError?: (message: string) => void;
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readDetail(res: Response): Promise<string> {
  try {
    const data: unknown = await res.json();
    if (data && typeof data === "object") {
      const detail = (data as { detail?: unknown }).detail;
      if (typeof detail === "string" && detail) return detail;
    }
  } catch {
    /* badan bukan JSON — abaikan */
  }
  return "";
}

export class DatabaseLabAgentController {
  private lastResultText: string | null = null;

  private storedToken(): string | null {
    try {
      return window.sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  private storeToken(token: string | null): void {
    try {
      if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
      else window.sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* sessionStorage tak tersedia — token hidup di memori sesi saja */
    }
  }

  async createSession(): Promise<string> {
    const res = await fetch(apiUrl("/v1/labs/db/session"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      const detail = await readDetail(res);
      throw new HttpError(
        res.status,
        detail || `Gagal membuat sesi AI (HTTP ${res.status}).`,
      );
    }
    const data: unknown = await res.json();
    const token =
      data && typeof data === "object"
        ? (data as { session_token?: unknown }).session_token
        : undefined;
    if (typeof token !== "string" || !token) {
      throw new Error("Respons sesi AI tidak memuat session_token.");
    }
    this.storeToken(token);
    return token;
  }

  /** Pastikan ada token sesi (dipakai UI saat halaman dimuat). */
  async initSession(): Promise<void> {
    if (!this.storedToken()) await this.createSession();
  }

  async closeSession(): Promise<void> {
    const token = this.storedToken();
    this.storeToken(null);
    if (!token) return;
    try {
      await fetch(apiUrl("/v1/labs/db/session/close"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_token: token }),
        keepalive: true,
      });
    } catch {
      /* penutupan sesi bersifat best-effort */
    }
  }

  private async chatOnce(prompt: string): Promise<{ reply: string; query: string }> {
    let token = this.storedToken();
    if (!token) token = await this.createSession();
    for (let authAttempt = 0; authAttempt < 2; authAttempt++) {
      let schema: Awaited<ReturnType<typeof dbManager.getLocalSchema>> = { tables: [] };
      try {
        schema = await dbManager.getLocalSchema();
      } catch {
        /* skema kosong lebih baik daripada gagal total */
      }
      const res = await fetch(apiUrl("/v1/labs/db/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_token: token,
          prompt,
          schema,
          ...(this.lastResultText ? { last_result: this.lastResultText } : {}),
        }),
      });
      if (res.status === 401 && authAttempt === 0) {
        // Token tidak dikenal / kedaluwarsa: buang, buat sesi baru,
        // ulangi request yang sama tepat satu kali.
        this.storeToken(null);
        token = await this.createSession();
        continue;
      }
      if (!res.ok) {
        const detail = await readDetail(res);
        if (res.status === 429) {
          throw new HttpError(429, detail || "Terlalu banyak permintaan — coba lagi sebentar lagi.");
        }
        throw new HttpError(
          res.status,
          detail || `Permintaan ke AI gagal (HTTP ${res.status}).`,
        );
      }
      const data: unknown = await res.json();
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
      return {
        reply: typeof obj.reply === "string" ? obj.reply : "",
        query: typeof obj.query === "string" ? obj.query : "",
      };
    }
    throw new Error("Sesi AI tidak valid.");
  }

  async ask(prompt: string, callbacks: ChatCallbacks): Promise<void> {
    let currentPrompt = prompt;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      let reply: string;
      let query: string;
      try {
        ({ reply, query } = await this.chatOnce(currentPrompt));
      } catch (err) {
        callbacks.onError?.(err instanceof Error ? err.message : String(err));
        return;
      }
      if (reply) callbacks.onReply?.(reply);
      if (!query.trim()) return; // mode tanya biasa — tidak ada eksekusi
      callbacks.onQuery?.(query, attempt);
      try {
        const result = await dbManager.executeQuery(query);
        if (result.columns.length > 0) {
          this.lastResultText = truncateResult(result.columns, result.rows);
        }
        callbacks.onResult?.(result);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (attempt >= MAX_ATTEMPTS) {
          callbacks.onError?.(
            `Kueri gagal setelah ${MAX_ATTEMPTS} percobaan. Error terakhir: ${message}`,
          );
          return;
        }
        currentPrompt = `Kueri ini gagal: ${query}\nError: ${message}. Perbaiki.`;
      }
    }
  }
}

export const agentController = new DatabaseLabAgentController();
