<script lang="ts">
  import LoadFailed from "$lib/components/mado/LoadFailed.svelte";
  import { Send } from "lucide-svelte";
  import { page } from "$app/state";
  import SentCard from "$lib/components/mado/SentCard.svelte";
  import { placeholderSent } from "$lib/placeholders.js";
  import type { KoeAnswers, SentItem } from "$lib/types.js";
  import { readSentAnswers } from "$lib/api.js";
  import { batchAnswers, keyOf } from "$lib/sentAnswers.js";
  import { SvelteMap } from "svelte/reactivity";

  interface Props {
    sent: Promise<SentItem[]>;
    firstAnswers: Promise<KoeAnswers[]>;
    selfAvatar?: string;
  }

  let { sent, firstAnswers, selfAvatar }: Props = $props();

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
  const requestOf = (i: SentItem) => `${keyOf(i)}:${i.answerCount}`;

  function keep(koes: KoeAnswers[]) {
    for (const k of koes) bodies.set(keyOf(k), { answers: k.answers, failed: k.failed });
  }

  $effect(() => {
    firstAnswers.then(keep);
  });

  function loadAnswers(items: SentItem[]) {
    const waiting = items.filter((i) => !i.answersIncluded && !requested.has(requestOf(i)));
    for (const batch of batchAnswers(waiting)) {
      for (const i of batch) requested.add(requestOf(i));
      readSentAnswers(batch.map((i) => ({ ownerDid: i.ownerDid, koeRkey: i.koeRkey })))
        .then((res) => res.koes)
        .catch(() => batch.map((i) => ({ ownerDid: i.ownerDid, koeRkey: i.koeRkey, answers: [], failed: true })))
        .then((koes) => {
          keep(koes);
          const failed = new Set(koes.filter((k) => k.failed).map(keyOf));
          for (const i of batch) if (failed.has(keyOf(i))) requested.delete(requestOf(i));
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
