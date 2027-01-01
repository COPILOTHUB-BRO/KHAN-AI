/**
 * Browser voice helpers.
 *
 * Speaking: the core renders the audio when it is reachable, otherwise the
 * browser speech engine takes over. Listening: the browser SpeechRecognition
 * API does the work, with a wake-word gate for hands-free mode.
 */

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
};

const recognitionCtor = (): (new () => SpeechRecognitionLike) | null => {
  const w = globalThis as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const sttSupported = () => recognitionCtor() !== null;

export interface SttSession {
  stop: () => void;
}

export interface SttOptions {
  lang?: string;
  continuous?: boolean;
  wakeWord?: string;
}

/**
 * Start speech recognition.
 *
 * In hands-free mode the microphone stays open and transcripts are only
 * emitted once the wake word has been heard.
 */
export const startStt = (
  onText: (text: string) => void,
  options: SttOptions = {},
): SttSession | null => {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.continuous = options.continuous ?? false;
  recognition.interimResults = true;
  recognition.lang = options.lang ?? "en-US";

  let finalText = "";
  let armed = !options.wakeWord;

  recognition.onresult = (event: any) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const chunk = event.results[i][0]?.transcript ?? "";
      if (event.results[i].isFinal) finalText += chunk;
      else interim += chunk;
    }
    const spoken = (finalText + interim).trim();
    if (!spoken) return;
    if (!armed) {
      if (spoken.toLowerCase().includes(String(options.wakeWord).toLowerCase())) {
        armed = true;
        const after = spoken.split(String(options.wakeWord)).slice(1).join(" ").trim();
        if (after) onText(after);
      }
      return;
    }
    onText(spoken);
  };

  recognition.onerror = () => {
    /* the caller keeps the mic closed after an error */
  };

  try {
    recognition.start();
  } catch {
    return null;
  }

  return {
    stop: () => {
      try {
        recognition.stop();
        recognition.abort();
      } catch {
        /* already stopped */
      }
    },
  };
};

/** Speak a line with the browser engine (fallback when no core is reachable). */
export const speakWithBrowser = (text: string, rate = 1) => {
  const synth = (globalThis as any).speechSynthesis;
  if (!synth || typeof synth.speak !== "function") return false;
  try {
    synth.cancel();
    const utter = new globalThis.SpeechSynthesisUtterance(text);
    utter.rate = rate;
    utter.pitch = 1;
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
};

/** Stop anything that is currently being spoken. */
export const stopSpeaking = () => {
  const synth = (globalThis as any).speechSynthesis;
  try {
    if (synth && typeof synth.cancel === "function") synth.cancel();
  } catch {
    /* ignore */
  }
};
