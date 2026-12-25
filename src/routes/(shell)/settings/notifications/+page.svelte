<script lang="ts">
  import { bskyProfileUrl } from "$lib/urls.js";
  import { failureText, followOfficial, saveNotificationPrefs } from "$lib/api.js";
  import { untrack } from "svelte";
  import { Bell, Check, AlertCircle, UserPlus, ArrowLeft } from "lucide-svelte";
  import BlueskyIcon from "$lib/components/ui/BlueskyIcon.svelte";
  import Toggle from "$lib/components/ui/Toggle.svelte";
  import Button from "$lib/components/ui/Button.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  let followed = $state<boolean | null>(untrack(() => data.following));
  let enabled = $state(untrack(() => data.dmEnabled));

  let followBusy = $state(false);
  let followErrorText = $state<string | null>(null);
  let toggleBusy = $state(false);
  let toggleFailed = $state(false);

  const profileUrl = $derived(
    data.official ? bskyProfileUrl(data.official.handle) : "#"
  );

  async function follow() {
    if (followBusy) return;
    followBusy = true;
    followErrorText = null;
    try {
      await followOfficial();
      followed = true;
    } catch (err) {
      followErrorText = failureText(err, "フォローに失敗しました。時間をおいてもう一度お試しください。");
    } finally {
      followBusy = false;
    }
  }

  async function persistToggle(next: boolean) {
    toggleBusy = true;
    toggleFailed = false;
    try {
      await saveNotificationPrefs(next);
    } catch {
      enabled = !next;
      toggleFailed = true;
    } finally {
      toggleBusy = false;
    }
  }
</script>

<svelte:head>
  <title>通知設定 | Mado</title>
</svelte:head>

<div data-suisou-layout="stack gap-3" data-suisou="container-s py-4 px-3">
  <div>
    <Button href="/settings" variant="ghost">
      {#snippet leftIcon()}<ArrowLeft />{/snippet}
      設定に戻る
    </Button>
  </div>
  <h1 data-suisou-text="fs-24 fw-700">通知設定</h1>

  {#if !data.official}
    <div data-suisou-tray data-suisou-layout="stack center" data-suisou="bd-dash p-4">
      <Bell data-suisou-text="fs-32" data-suisou="note" />
      <p data-suisou-text="fs-14" data-suisou="note">
        DM通知は現在準備中です。もうしばらくお待ちください。
      </p>
    </div>
  {:else}
    <div data-suisou-tray data-suisou="p-0">
      <label data-suisou-item="media" data-suisou="p-3">
        <Bell data-suisou-item="media-figure" data-suisou-text="fs-20" data-suisou="accent" />
        <span data-suisou-item="media-content">
          <span data-suisou-text="fs-16 fw-700">新着をDMで受け取る</span>
          <span data-suisou-text="fs-14" data-suisou="note" class="doc">
            Mado公式（@{data.official?.handle}）から、新しい声が届いたときにDMでお知らせします。
          </span>
        </span>
        <span data-suisou-item="media-tail">
          <Toggle
            bind:checked={enabled}
            disabled={(followed !== true && !enabled) || toggleBusy}
            onCheckedChange={persistToggle}
          />
        </span>
      </label>

      {#if toggleFailed}
        <p data-suisou-layout="row" data-suisou-text="fs-12" data-suisou="error p-3" role="alert">
          <AlertCircle data-suisou-text="fs-16" />
          設定の保存に失敗しました。時間をおいてもう一度お試しください。
        </p>
      {/if}

      {#if followed !== true}
        <div data-suisou-layout="stack" data-suisou="bd-top p-3">
          <div data-suisou-item="media">
            <AlertCircle data-suisou-item="media-figure" data-suisou-text="fs-20" data-suisou="note" />
            <p data-suisou-item="media-content" data-suisou-text="fs-14" data-suisou="note" class="doc">
              {#if followed === null}
                公式アカウントをフォローしているか確かめられませんでした。DMで通知を受け取るには、公式アカウントのフォローが必要です。
              {:else}
                DMで通知を受け取るには、公式アカウントのフォローが必要です。
              {/if}
            </p>
          </div>
          <div data-suisou-layout="row wrap">
            <Button loading={followBusy} onclick={follow}>
              {#snippet leftIcon()}<UserPlus />{/snippet}
              公式（@{data.official?.handle}）をフォロー
            </Button>
            <a
              data-suisou-layout="row"
              data-suisou-text="fs-14 link"
              data-suisou="note"
              href={profileUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Blueskyで開く
              <BlueskyIcon data-suisou-text="fs-16" />
            </a>
          </div>
          {#if followErrorText}
            <p data-suisou-layout="row" data-suisou-text="fs-12" data-suisou="error" role="alert">
              <AlertCircle data-suisou-text="fs-16" />
              {followErrorText}
            </p>
          {/if}
        </div>
      {:else}
        <div data-suisou-layout="row" data-suisou-text="fs-14" data-suisou="bd-top p-3 note">
          <Check data-suisou-text="fs-16" data-suisou="success" />
          {#if enabled}
            <span data-suisou-layout="grow">
              新着はMado公式からDMで届きます。
              <span data-suisou="note">（公式のフォローを外すと届かなくなります）</span>
            </span>
          {:else}
            <span data-suisou-layout="grow">公式アカウントをフォロー中です。上のスイッチで通知をONにできます。</span>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>
