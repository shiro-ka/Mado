<script lang="ts">
  import LoadFailed from "$lib/components/mado/LoadFailed.svelte";
  import { Send } from "lucide-svelte";
  import { page } from "$app/state";
  import SentCard from "$lib/components/mado/SentCard.svelte";
  import { placeholderSent } from "$lib/placeholders.js";
  import type { SentItem } from "$lib/types.js";
  import { readSentAnswers } from "$lib/api.js";
  import { ANSWERS_PER_CALL, SHOWN_ANSWERS } from "$lib/sentAnswers.js";
  import { SvelteMap } from "svelte/reactivity";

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

  const PAGE_SIZE = 20;
  let shown = $state(PAGE_SIZE);
  const bodies = new SvelteMap<string, { answers: string[]; failed: boolean }>();
  const requested = new Set<string>();
  const keyOf = (i: { ownerDid: string; koeRkey: string }) => `${i.ownerDid}:${i.koeRkey}`;

  const requestOf = (i: SentItem) => `${keyOf(i)}:${i.answerCount}`;

  function loadAnswers(items: SentItem[]) {
    const batches: SentItem[][] = [];
    let batch: SentItem[] = [];
    let slots = 0;
    for (const item of items) {
      if (item.answerCount === 0 || requested.has(requestOf(item))) continue;
      requested.add(requestOf(item));
      const need = Math.min(item.answerCount, SHOWN_ANSWERS);
      if (slots + need > ANSWERS_PER_CALL) {
        batches.push(batch);
        batch = [];
        slots = 0;
      }
      batch.push(item);
      slots += need;
    }
    if (batch.length) batches.push(batch);
    for (const b of batches) {
      readSentAnswers(b.map((i) => ({ ownerDid: i.ownerDid, koeRkey: i.koeRkey })))
        .then((res) => {
          for (const k of res.koes) bodies.set(keyOf(k), { answers: k.answers.map((a) => a.body), failed: k.failed });
          const failed = new Set(res.koes.filter((k) => k.failed).map(keyOf));
          for (const i of b) if (failed.has(keyOf(i))) requested.delete(requestOf(i));
        })
        .catch(() => {
          for (const i of b) {
            bodies.set(keyOf(i), { answers: [], failed: true });
            requested.delete(requestOf(i));
          }
        });
    }
  }

  function more(total: number) {
    return (node: HTMLElement) => {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting) && shown < total) shown += PAGE_SIZE;
      }, { rootMargin: "400px 0px" });
      observer.observe(node);
      return () => observer.disconnect();
    };
  }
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

  {#if filtered.length === 0}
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
    {@const visible = filtered.slice(0, shown)}
    <div data-suisou-layout="stack gap-3" {@attach () => loadAnswers(visible)}>
      {#each visible as item (keyOf(item))}
        {@const loaded = bodies.get(keyOf(item))}
        <SentCard
          {item}
          answers={loaded?.answers}
          answersFailed={loaded?.failed}
          {selfAvatar}
          showNewTag={tab !== "new" && item.hasNewAnswer}
        />
      {/each}
    </div>
    {#if shown < filtered.length}
      <div {@attach more(filtered.length)}></div>
    {/if}
  {/if}
{:catch}
  <LoadFailed />
{/await}
