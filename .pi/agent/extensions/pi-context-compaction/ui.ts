/** Terminal-only dialogs for the off-transcript refactoring interaction. */
import { BorderedLoader, type ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { RefactorCancelled, terminalText, type Question, type Review } from "./refactor.ts";

/** The outcome of one cancellable provider request. */
type Outcome<T> = { value: T } | { error: unknown };

/** Run a provider request under a modal loader that owns the terminal input.
 * @param ui Pi's interactive UI.
 * @param title Loader label, including the selected backend.
 * @param request Request receiving the loader's cancellation signal.
 * @returns The response; rejects on Escape or request failure.
 */
export async function requestWithLoader<T>(ui: ExtensionUIContext, title: string, request: (signal: AbortSignal) => Promise<T>) {
  const result = await ui.custom<Outcome<T>>((tui, theme, _kb, done) => {
    const loader = new BorderedLoader(tui, theme, title, { cancellable: true });
    loader.onAbort = () => done({ error: new RefactorCancelled() });
    Promise.resolve().then(() => request(loader.signal)).then(value => {
      if (!loader.signal.aborted) done({ value });
    }, error => {
      if (!loader.signal.aborted) done({ error });
    });
    return loader;
  });
  if (!result) throw new RefactorCancelled();
  if ("error" in result) throw result.error;
  return result.value;
}

async function readScreen(
  ui: ExtensionUIContext, title: string, text: string, help: string, keys: string,
): Promise<string | undefined> {
  return ui.custom<string | undefined>((tui, theme, kb, done) => {
    const safeText = terminalText(text).replace(/\t/g, "    ");
    let top = 0;
    let viewport = 1;
    let total = 0;
    let cachedWidth = -1;
    let lines: string[] = [];
    return {
      render(width) {
        if (cachedWidth !== width) {
          lines = safeText.split("\n").flatMap(line => wrapTextWithAnsi(line, Math.max(1, width)));
          cachedWidth = width;
        }
        total = lines.length;
        const helpLines = wrapTextWithAnsi(help, Math.max(1, width));
        viewport = Math.max(1, Math.min(22, tui.terminal.rows - 7 - helpLines.length));
        top = Math.max(0, Math.min(top, total - viewport));
        return [
          truncateToWidth(theme.fg("accent", `${title}  [${top + 1}–${Math.min(top + viewport, total)}/${total}]`), width),
          ...lines.slice(top, top + viewport),
          ...helpLines.map(line => theme.fg("muted", line)),
        ];
      },
      invalidate() { cachedWidth = -1; },
      handleInput(data) {
        if (matchesKey(data, "escape") || kb.matches(data, "tui.select.cancel")) return done(undefined);
        if (data.length === 1 && keys.includes(data.toLowerCase())) return done(data.toLowerCase());
        if (matchesKey(data, "pageUp")) top -= viewport;
        else if (matchesKey(data, "pageDown")) top += viewport;
        else if (matchesKey(data, "home")) top = 0;
        else if (matchesKey(data, "end")) top = total;
        else if (kb.matches(data, "tui.select.up")) top--;
        else if (kb.matches(data, "tui.select.down")) top++;
        else return;
        tui.requestRender();
      },
    };
  }, { blocked: { kind: "question", message: title } });
}

/** Show the complete proposal in a scrollable preview and wait for an explicit decision.
 * @param ui Pi's interactive UI.
 * @param draft Complete replacement text as it will be stored if accepted.
 * @returns Acceptance, revision instructions, or cancellation.
 */
export async function reviewDraft(ui: ExtensionUIContext, draft: string): Promise<Review> {
  const choice = await readScreen(ui, "Proposed context", draft, "↑↓ PgUp/PgDn scroll · A accept and apply · R request revision · Esc cancel", "ar");
  if (choice === "a") return { action: "accept" };
  if (choice === "r") {
    const feedback = (await ui.editor("Revision instructions (Esc cancels the operation)", ""))?.trim();
    if (feedback) return { action: "revise", feedback };
  }
  return { action: "cancel" };
}

/** Present a clarification and allow an alternative, a free-form answer, explicit deferral, or cancellation.
 * @param ui Pi's interactive UI.
 * @param question Ambiguity and options supplied by the isolated model.
 * @returns Clarification text (including explicit deferral), or null on cancellation.
 */
export async function clarify(ui: ExtensionUIContext, question: Question): Promise<string | null> {
  const alternatives = question.alternatives ?? [];
  const digits = alternatives.map((_, i) => `${i + 1}`).join("");
  const body = [question.background, question.question, ...alternatives.map((option, i) => `${i + 1}. ${option}`)]
    .filter(Boolean).join("\n\n");
  while (true) {
    const choice = await readScreen(ui, "Clarification", body,
      `↑↓ scroll · ${digits ? `1–${digits.at(-1)} choose · ` : ""} E free-form answer · U leave unresolved · Esc cancel`, `eu${digits}`);
    if (!choice) return null;
    if (choice === "u") return "The user explicitly left this question unresolved. Preserve it as open.";
    if (choice !== "e") return alternatives[Number(choice) - 1];
    const answer = await ui.editor("Your clarification (Esc cancels the operation)", "");
    if (answer === undefined) return null;
    if (answer.trim()) return answer.trim();
  }
}
