<script lang="ts">
  import { User, ChevronRight } from "lucide-svelte";
  import { formatDate } from "$lib/date.js";
  import { SHOWN_ANSWERS } from "$lib/sentAnswers.js";
  import { truncate } from "$lib/text.js";
  import type { SentItem } from "$lib/types.js";

  interface Props {
    item: SentItem;
    answers?: string[];
    answersFailed?: boolean;
    selfAvatar?: string;
    showNewTag?: boolean;
    loading?: boolean;
  }

  let { item, answers, answersFailed = false, selfAvatar, showNewTag = false, loading = false }: Props = $props();

  const shownCount = $derived(Math.min(item.answerCount, SHOWN_ANSWERS));
  const hiddenAnswers = $derived(item.answerCount - shownCount);
  const answerRows = $derived(answers ?? Array.from({ length: answersFailed ? 0 : shownCount }, () => undefined));
  const name = $derived(item.ownerDisplayName || item.ownerHandle);
</script>

{#snippet circle(src: string | undefined, size: string)}
  {#if src}
    <img {src} alt="" data-suisou-item="circle {size}" />
  {:else}
    <span data-suisou-item="circle {size}"><User data-suisou-text={size === "small" ? "fs-12" : "fs-16"} /></span>
  {/if}
{/snippet}

{#snippet content()}
  <div data-suisou-item="media-content">
    <div data-suisou-item="media">
      <span data-suisou-item="media-figure">{@render circle(selfAvatar, "small")}</span>
      <span data-suisou-item="media-content">
        <span data-suisou-text="fs-14 clamp-2 pre-line" data-suisou="note">{truncate(item.body, 120)}</span>
      </span>
    </div>
    {#if hiddenAnswers > 0}
      <span data-suisou-text="fs-12" data-suisou="mt-2 note">ほか {hiddenAnswers} 件の返信</span>
    {/if}
    {#if answersFailed}
      <span data-suisou-text="fs-12" data-suisou="mt-2 note">返信を読み込めませんでした</span>
    {/if}
    {#each answerRows as a}
      <div data-suisou-item="media" data-suisou="mt-2">
        <span data-suisou-item="media-figure">{@render circle(item.ownerAvatar, "")}</span>
        <div data-suisou-item="media-content">
          <span data-suisou-text="fs-14 fw-500 clamp-1">{name ?? "窓のオーナー"}</span>
          {#if a === undefined}
            <span data-suisou-text="clamp-1" data-suisou="note" aria-busy="true">読み込み中</span>
          {:else}
            <span data-suisou-text="clamp-2 pre-line">{a}</span>
          {/if}
        </div>
      </div>
    {/each}
  </div>
{/snippet}

<div data-suisou-tray={item.href ? "link" : ""} data-suisou-layout="stack gap-0" data-suisou="p-0" aria-busy={loading || undefined} inert={loading}>
  <div data-suisou="bd-bottom py-1 px-2" data-suisou-layout="row between">
    <span data-suisou-layout="row gap-1 grow">
      {@render circle(item.ownerAvatar, "small")}
      {#if name}
        <span data-suisou-text="fs-12 fw-500 clamp-1">{name}</span>
      {:else}
        <span data-suisou-text="fs-12" data-suisou="note">窓のオーナーが分かりません</span>
      {/if}
      {#if item.boxTitle}
        <span data-suisou-text="fs-12" data-suisou="note">·</span>
        <span data-suisou-text="fs-12 clamp-1" data-suisou="note" class="title">{item.boxTitle}</span>
      {/if}
    </span>
    <span data-suisou-layout="row gap-1">
      {#if showNewTag}
        <span data-suisou-item="tag" data-suisou="accent">新しい返信</span>
      {/if}
      <span data-suisou-text="fs-12" data-suisou="note">{formatDate(item.sentAt)}</span>
    </span>
  </div>
  {#if item.href}
    <a href={item.href} data-suisou-item="media" data-suisou="p-2">
      {@render content()}
      <span data-suisou-item="media-tail" class="go"><ChevronRight data-suisou="note" /></span>
    </a>
  {:else}
    <div data-suisou-item="media" data-suisou="p-2">
      {@render content()}
    </div>
  {/if}
</div>

<style>
  .go {
    align-self: center;
  }
  .title {
    flex: 0 1000 auto;
  }
</style>
