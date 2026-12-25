<script lang="ts">
  import RefreshButton from "$lib/components/mado/RefreshButton.svelte";
  import SentList from "$lib/components/mado/SentList.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>送信トレイ | Mado</title>
</svelte:head>

<div data-suisou-layout="stack gap-3" data-suisou="container-s py-4 px-3">
  <div data-suisou-layout="row between">
    <h1 data-suisou-text="fs-24 fw-700">送信トレイ</h1>
    <RefreshButton />
  </div>

  <SentList sent={data.sent} firstAnswers={data.firstAnswers} selfAvatar={data.session?.avatar} />
</div>
