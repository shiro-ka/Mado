<script lang="ts">
  import { failureText, startLogin } from "$lib/api.js";
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import ErrorNotice from "$lib/components/ui/ErrorNotice.svelte";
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
  const next = $derived.by(() => {
    const query = new URLSearchParams(page.url.search);
    const given = safeNext(query.get("next"));
    if (given || page.url.pathname === "/") return given;
    for (const notice of ["login_error", "relogin"]) query.delete(notice);
    return `${page.url.pathname}${query.size ? `?${query}` : ""}`;
  });

  let handle = $state("");
  let busy = $state<"bsky" | "handle" | null>(null);
  let errorText = $state("");
  let failedDialog = $state<HTMLDialogElement>();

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
        errorText = failureText(err, "ログインできませんでした。もう一度お試しください。");
        failedDialog?.showModal();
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
  <Button variant={block ? "ghost" : "default"} {block} {leftIcon} loading={busy === "bsky"} disabled={busy !== null} onclick={() => login("bsky")} {...rest}>{label ?? "Blueskyでログイン"}</Button>

  <dialog
    bind:this={failedDialog}
    closedby="any"
    aria-label="ログインできませんでした"
    data-suisou-tray
    data-suisou="p-4"
    data-suisou-text="start"
  >
    <form method="dialog" data-suisou-layout="stack gap-3">
      <ErrorNotice>{errorText}</ErrorNotice>
      <div data-suisou-layout="row end">
        <Button type="submit" variant="outline">閉じる</Button>
      </div>
    </form>
  </dialog>
{:else}
  <Button variant="ghost" {block} {leftIcon} commandfor={dialogId} command="show-modal" {...rest}>{label ?? "ほかのサーバーでログイン"}</Button>

  <dialog
    id={dialogId}
    closedby={busy === "handle" ? "none" : "any"}
    data-suisou-tray
    data-suisou="p-4"
    data-suisou-text="start"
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
        <ErrorNotice>{errorText}</ErrorNotice>
      {/if}
      <div data-suisou-layout="row end">
        <Button type="button" variant="outline" commandfor={dialogId} command="close" disabled={busy === "handle"}>
          キャンセル
        </Button>
        <Button type="submit" loading={busy === "handle"} disabled={!handle.trim() || busy !== null}>
          ログインする
        </Button>
      </div>
    </form>
  </dialog>
{/if}
