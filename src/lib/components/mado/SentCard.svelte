<script lang="ts">
  import Avatar from "$lib/components/ui/Avatar.svelte";
  import { ChevronRight } from "lucide-svelte";
  import { formatDate } from "$lib/date.js";
  import { truncate } from "$lib/text.js";
  import type { SentItem } from "$lib/types.js";

  interface Props {
    item: SentItem;
    selfAvatar?: string;
    showNewTag?: boolean;
    loading?: boolean;
  }

  let { item, selfAvatar, showNewTag = false, loading = false }: Props = $props();

  const shownAnswers = $derived(item.answers.slice(-2));
  const hiddenAnswers = $derived(item.answers.length - shownAnswers.length);
  const name = $derived(item.ownerDisplayName || item.ownerHandle);
</script>

{#snippet content()}
  <div data-suisou-item="media-content">
    <div data-suisou-item="media">
      <span data-suisou-item="media-figure"><Avatar src={selfAvatar} size="small" /></span>
      <span data-suisou-item="media-content">
        <span data-suisou-text="fs-14 clamp-2 pre-line" data-suisou="note">{truncate(item.body, 120)}</span>
      </span>
    </div>
    {#if item.failed}
      <span data-suisou-text="fs-12" data-suisou="mt-2 note">返信を読み込めませんでした</span>
    {/if}
    {#if hiddenAnswers > 0}
      <span data-suisou-text="fs-12" data-suisou="mt-2 note">ほか {hiddenAnswers} 件の返信</span>
    {/if}
    {#each shownAnswers as a}
      <div data-suisou-item="media" data-suisou="mt-2">
        <span data-suisou-item="media-figure"><Avatar src={item.ownerAvatar} /></span>
        <div data-suisou-item="media-content">
          <span data-suisou-text="fs-14 fw-500 clamp-1">{name ?? "窓のオーナー"}</span>
          <span data-suisou-text="clamp-2 pre-line">{a}</span>
        </div>
      </div>
    {/each}
  </div>
{/snippet}

<div data-suisou-tray={item.href ? "link" : ""} data-suisou-layout="stack gap-0" aria-busy={loading || undefined} inert={loading}>
  <div data-suisou-tray="bleed" data-suisou="bd-bottom py-1 px-2" data-suisou-layout="row between">
    <span data-suisou-layout="row gap-1 grow">
      <Avatar src={item.ownerAvatar} size="small" />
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
    <a href={item.href} data-suisou-item="media">
      {@render content()}
      <span data-suisou-item="media-tail" class="go"><ChevronRight data-suisou="note" /></span>
    </a>
  {:else}
    <div data-suisou-item="media">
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
