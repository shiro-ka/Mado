<script lang="ts">
  import { Bell, ChevronRight } from "lucide-svelte";
  import { page } from "$app/state";
  import ErrorNotice from "$lib/components/ui/ErrorNotice.svelte";
  import RefreshButton from "$lib/components/mado/RefreshButton.svelte";
  import InboxList from "$lib/components/mado/InboxList.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const relogin = $derived(data.accounts.find((a) => !a.active && a.did === page.url.searchParams.get("relogin")));
</script>

<svelte:head>
  <title>受信トレイ | Mado</title>
</svelte:head>

<div data-suisou-layout="stack gap-3" data-suisou="container-s py-4 px-3">
  <div data-suisou-layout="row between">
    <h1 data-suisou-text="fs-24 fw-700">受信トレイ</h1>
    <RefreshButton />
  </div>

  {#if page.url.searchParams.has("login_error")}
    <ErrorNotice>ログインできませんでした。もう一度お試しください。</ErrorNotice>
  {/if}

  {#if relogin}
    <ErrorNotice>@{relogin.handle} はログインが切れています。「アカウントを追加」からログインし直してください。</ErrorNotice>
  {/if}

  {#if !data.dmTouched}
    <a data-suisou-item="notice" data-suisou="accent" data-suisou-layout="row" data-suisou-text="fs-14" href="/settings/notifications">
      <Bell data-suisou-text="fs-20" data-suisou="accent" />
      <span data-suisou-layout="grow">新着をDMで受け取る設定</span>
      <ChevronRight data-suisou-text="fs-20" data-suisou="note" />
    </a>
  {/if}

  <InboxList inbox={data.inbox} ownerAvatar={data.session?.avatar} />
</div>
