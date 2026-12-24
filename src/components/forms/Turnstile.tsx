"use client";

import Script from "next/script";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { TurnstileAction } from "@/lib/forms/turnstile";

/**
 * Cloudflare Turnstile, rendered explicitly. The script is added only on
 * pages with a form, and only when the form comes near the screen or gets
 * focus, so it never slows the first load.
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 * Turnstile puts its token in a hidden input named cf-turnstile-response
 * inside the container, so it is sent with the form.
 */

type TurnstileApi = {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export type TurnstileHandle = {
  /** Tokens work once: get a new one after every submit that did not succeed. */
  reset(): void;
  hasToken(): boolean;
};

type Props = {
  siteKey: string;
  /** Sent with the token and checked by the server (src/lib/forms/turnstile.ts). */
  action: TurnstileAction;
  /** The form the widget belongs to; focus inside it starts loading. */
  formRef: React.RefObject<HTMLFormElement | null>;
  /** Called each time the widget has a new token. */
  onToken?: () => void;
};

export const Turnstile = forwardRef<TurnstileHandle, Props>(function Turnstile({ siteKey, action, formRef, onToken }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const token = useRef("");
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);
  const [wanted, setWanted] = useState(false);
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    reset() {
      token.current = "";
      if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
    },
    hasToken: () => token.current !== "",
  }));

  // Start loading when the form is close to the screen or gets focus.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const start = () => setWanted(true);
    form.addEventListener("focusin", start, { once: true });
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) start();
    }, { rootMargin: "200px" });
    observer.observe(form);
    return () => {
      form.removeEventListener("focusin", start);
      observer.disconnect();
    };
  }, [formRef]);

  const renderWidget = useCallback(() => {
    if (!box.current || !window.turnstile || widgetId.current) return;
    widgetId.current = window.turnstile.render(box.current, {
      sitekey: siteKey,
      action,
      size: "flexible",
      appearance: "interaction-only",
      callback: (t: string) => {
        token.current = t;
        onTokenRef.current?.();
      },
      "expired-callback": () => {
        token.current = "";
      },
      "error-callback": () => {
        token.current = "";
      },
    });
  }, [siteKey, action]);

  // After a client-side page change the script may already be on the page, or
  // still loading for the page before; next/script then may not call onReady
  // for this copy, so also watch for window.turnstile to appear.
  useEffect(() => {
    if (!wanted || ready) return;
    if (window.turnstile) {
      setReady(true);
      return;
    }
    const timer = window.setInterval(() => {
      if (window.turnstile) {
        window.clearInterval(timer);
        setReady(true);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [wanted, ready]);

  useEffect(() => {
    if (ready) renderWidget();
  }, [ready, renderWidget]);

  useEffect(
    () => () => {
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    },
    [],
  );

  return (
    <>
      {wanted && (
        <Script
          src={SCRIPT_SRC}
          strategy="afterInteractive"
          onReady={() => setReady(true)}
        />
      )}
      <div ref={box} data-action={action} />
    </>
  );
});
