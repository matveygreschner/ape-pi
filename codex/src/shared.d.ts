// Type-only boundary for the shared hooks. Claude's runtime is never loaded.
declare module 'claude-code' {
  export type SessionMessage = { role: string; text?: string }
  export interface EngineInterface {
    http: { fetch(url: string, options: { timeoutMs: number }): Promise<{ ok: boolean; status: number; text: string }> }
    model: { complete(request: { model: string; system: string; prompt: string; maxTokens: number; timeoutMs: number }): Promise<{ isAnswered: true; text: string } | { isAnswered: false; reason: string }> }
    process: { run(args: string[], options: { cwd: string; env?: Record<string, string>; timeoutMs?: number; stdin?: string }): Promise<{ exitCode: number; stdout: string; stderr: string }> }
    ui: { toast(text: string): void }
    // Not given by this panel: the shared installer then takes its usual path, and src/skills.ts saves the files itself on every system.
    session: { info(): Promise<{ platform?: string }> }
  }
}
