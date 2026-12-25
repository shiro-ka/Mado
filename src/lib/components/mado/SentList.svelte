<script lang="ts">
  import LoadFailed from "$lib/components/mado/LoadFailed.svelte";
  import { Send } from "lucide-svelte";
  import { page } from "$app/state";
  import SentCard from "$lib/components/mado/SentCard.svelte";
  import { placeholderSent } from "$lib/placeholders.js";
  import type { SentItem } from "$lib/types.js";

  interface Props {
    sent: Promise<SentItem[]>;
    selfAvatar?: string;
  }

  let { sent, selfAvatar }: Props = $props();

  type Tab = "new" | "all";
  const tab = $derived((page.url.searchParams.get("tab") ?? "new") as Tab);
  const tabs: { key: Tab; label: string }[] = [
    { key: "new", label: "新しい返信" },
    { key: "all", label: "すべて" },
  ];
</script>

{#await sent}
  <div data-suisou-layout="row">
    {#each tabs as t}
      <span data-suisou-button aria-current={tab === t.key ? "page" : undefined}>
        {t.label}
        {#if t.key === "new"}
          <span data-suisou-item="tag" data-suisou="invisible">0</span>
        {/if}
      </span>
    {/each}
  </div>
  <div data-suisou-layout="stack gap-3">
    {#each placeholderSent(4) as item}
      <SentCard {item} loading />
    {/each}
  </div>
{:then items}
  {@const newCount = items.filter((i) => i.hasNewAnswer).length}
  {@const failed = tab === "new" && items.some((i) => i.failed)}
  {@const filtered = tab === "new" ? items.filter((i) => i.hasNewAnswer) : items}

  <div data-suisou-layout="row">
    {#each tabs as t}
      <a data-suisou-button href={`?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined}>
        {t.label}
        {#if t.key === "new"}
          <span data-suisou-item="tag" data-suisou="accent">{newCount}</span>
        {/if}
      </a>
    {/each}
  </div>

  {#if filtered.length === 0 && failed}
    <LoadFailed />
  {:else if filtered.length === 0}
    <div data-suisou-tray data-suisou-layout="stack gap-3 center" data-suisou-text="center" data-suisou="bd-dash p-4">
      <Send data-suisou-text="fs-32" data-suisou="note" />
      <div data-suisou-layout="stack gap-1 center">
        {#if tab === "all"}
          <p data-suisou-text="fs-16 fw-700">まだ声を送っていません</p>
        {:else}
          <p data-suisou-text="fs-16 fw-700">返信を待っています...</p>
        {/if}
      </div>
    </div>
  {:else}
    <div data-suisou-layout="stack gap-3">
      {#each filtered as item (`${item.ownerDid}:${item.koeRkey}`)}
        <SentCard {item} {selfAvatar} showNewTag={tab !== "new" && item.hasNewAnswer} />
      {/each}
      {#if failed}
        <LoadFailed />
      {/if}
    </div>
  {/if}
{:catch}
  <LoadFailed />
{/await}
