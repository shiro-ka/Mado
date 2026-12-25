<script lang="ts">
  import { startLogin } from "$lib/api.js";
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import { AlertCircle } from "lucide-svelte";
  import Button from "$lib/components/ui/Button.svelte";
  import Input from "$lib/components/ui/Input.svelte";
  import { safeNext } from "$lib/loginNext.js";

  interface Props {
    label?: string;
    provider?: "bsky" | "other";
    addAccount?: boolean;
    block?: boolean;
    leftIcon?: Snippet;
    style?: string;
    "data-suisou-text"?: string;
  }

  let { label, provider = "bsky", addAccount = false, block = false, leftIcon, ...rest }: Props = $props();

  const uid = $props.id();
  const dialogId = `login-${uid}`;
  const next = $derived(
    safeNext(page.url.searchParams.get("next")) ??
      (page.url.pathname === "/" ? undefined : `${page.url.pathname}${page.url.search}`),
  );

  let handle = $state("");
  let busy = $state<"bsky" | "handle" | null>(null);
  let errorText = $state("");

  async function login(kind: "bsky" | "handle") {
    busy = kind;
    errorText = "";
    try {
      const data = await startLogin({
        next,
        addAccount,
        ...(kind === "handle" ? { handle: handle.trim().replace(/^@/, "") } : {}),
      });
      if (!data.redirectUrl) throw new Error("ログインできませんでした");
      window.location.href = data.redirectUrl;
    } catch (err) {
      busy = null;
      if (kind === "bsky") {
        window.location.href = "/?login_error=1";
      } else {
        errorText = err instanceof Error ? err.message : "ログインできませんでした";
      }
    }
  }

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (handle.trim()) login("handle");
  }
</script>

<svelte:window
  onpageshow={(e) => {
    if (e.persisted) busy = null;
  }}
/>

{#if provider === "bsky"}
  {#if block}
    <button type="button" data-suisou-button="block" disabled={busy !== null} onclick={() => login("bsky")}>
      {@render leftIcon?.()}
      {label ?? "Blueskyでログイン"}
    </button>
  {:else}
    <Button loading={busy === "bsky"} disabled={busy !== null} onclick={() => login("bsky")} {...rest}>{label ?? "Blueskyでログイン"}</Button>
  {/if}
{:else}
  {#if block}
    <button type="button" data-suisou-button="block" commandfor={dialogId} command="show-modal">
      {@render leftIcon?.()}
      {label ?? "ほかのサーバーでログイン"}
    </button>
  {:else}
    <Button variant="ghost" commandfor={dialogId} command="show-modal" {...rest}>{label ?? "ほかのサーバーでログイン"}</Button>
  {/if}

  <dialog
    id={dialogId}
    closedby={busy === "handle" ? "none" : "any"}
    data-suisou-tray
    data-suisou="p-4" class="dialog"
  >
    <form onsubmit={handleSubmit} data-suisou-layout="stack gap-3">
      <p data-suisou-text="fs-14">Bluesky以外のサーバーにアカウントがある場合は、ハンドルを入力してください。</p>
      <Input
        label="ハンドル"
        placeholder="yourname.example.com"
        bind:value={handle}
        disabled={busy !== null}
        autocomplete="username"
        inputmode="email"
        prefix="@"
      />
      {#if errorText}
        <p data-suisou-item="notice" data-suisou-layout="row" data-suisou="error" role="alert">
          <AlertCircle data-suisou-text="fs-16" />
          {errorText}
        </p>
      {/if}
      <div data-suisou-layout="row end">
        <Button type="button" variant="outline" commandfor={dialogId} command="close" disabled={busy === "handle"}>
          キャンセル
        </Button>
        <Button type="submit" variant="default" loading={busy === "handle"} disabled={!handle.trim() || busy !== null}>
          ログインする
        </Button>
      </div>
    </form>
  </dialog>
{/if}

<style>
  .dialog {
    text-align: start;
  }
</style>
