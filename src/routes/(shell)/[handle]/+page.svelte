<script lang="ts">
  import LoadFailed from "$lib/components/mado/LoadFailed.svelte";
  import OgMeta from "$lib/components/shell/OgMeta.svelte";
  import { profilePath, ogImagePath } from "$lib/urls.js";
  import { MessageCircle, Plus } from "lucide-svelte";
  import BlueskyIcon from "$lib/components/ui/BlueskyIcon.svelte";
  import Button from "$lib/components/ui/Button.svelte";
  import QuestionBoxCard from "$lib/components/mado/QuestionBoxCard.svelte";
  import BoxSendView from "$lib/components/mado/BoxSendView.svelte";
  import { placeholderBoxes } from "$lib/placeholders.js";
  import { CATCHPHRASE } from "$lib/brand.js";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.ownerName}の窓 - {CATCHPHRASE}</title>
  <meta name="description" content={CATCHPHRASE} />
</svelte:head>

<OgMeta
  title={`${data.ownerName}の窓`}
  description={CATCHPHRASE}
  url={data.origin + profilePath(data.cleanHandle)}
  image={data.origin + ogImagePath(profilePath(data.cleanHandle), data.cardVersion)}
/>

{#snippet listHead(count: string)}
  <div data-suisou-layout="row between">
    <div data-suisou-layout="row">
      <MessageCircle data-suisou-text="fs-16" data-suisou="note" />
      <h2 data-suisou-text="fs-14 fw-700" data-suisou="note">窓{count}</h2>
    </div>
    <Button href={`${profilePath(data.cleanHandle)}/new`} variant="default">
      {#snippet leftIcon()}<Plus />{/snippet}
      新しい窓を開ける
    </Button>
  </div>
{/snippet}

{#snippet profileCard(profile: { handle?: string; displayName?: string; avatar?: string; description?: string } | null, loading = false)}
  {@const displayName = profile?.displayName ?? `@${profile?.handle ?? data.cleanHandle}`}
  <div data-suisou-tray data-suisou-item="media" aria-busy={loading || undefined} inert={loading}>
    {#if profile?.avatar}
      <img
        data-suisou-item="circle large media-figure"
        src={profile.avatar}
        alt={profile.handle}
      />
    {:else}
      <div data-suisou-item="circle large media-figure">
        {(profile?.handle ?? data.cleanHandle)[0]?.toUpperCase() ?? "?"}
      </div>
    {/if}
    <div data-suisou-item="media-content">
      <h1 data-suisou-text="fs-20 fw-700">{displayName}</h1>
      <p data-suisou-text="fs-14" data-suisou="note">@{profile?.handle ?? data.cleanHandle}</p>
      {#if profile?.description}
        <p data-suisou-text="fs-14 pre-line" data-suisou="note" class="doc">{profile.description}</p>
      {/if}
      <a
        data-suisou-layout="row"
        data-suisou-text="fs-12 link"
        data-suisou="accent"
        href={`https://bsky.app/profile/${profile?.handle ?? data.cleanHandle}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <BlueskyIcon data-suisou-text="fs-16" />
        Blueskyで見る
      </a>
    </div>
  </div>
{/snippet}

{#if data.isOwner}
  <div data-suisou-layout="stack gap-3" data-suisou="container-s py-4 px-3">
    {#await data.detail}
      {@render profileCard({ description: "読み込み中" }, true)}
      {@render listHead("")}
      <div data-suisou-layout="stack gap-3" class="items">
        {#each placeholderBoxes(2) as box}
          <QuestionBoxCard {box} ownerHandle={data.cleanHandle} loading />
        {/each}
      </div>
    {:then detail}
      {@render profileCard(detail.profile)}

      {@render listHead(` (${detail.boxes.length})`)}

      {#if detail.boxes.length === 0}
        <div data-suisou-tray data-suisou-layout="stack center" data-suisou="bd-dash p-4">
          <p data-suisou-text="fs-14" data-suisou="note">まだ窓がありません</p>
          <Button href={`${profilePath(data.cleanHandle)}/new`} variant="default">
            {#snippet leftIcon()}<Plus />{/snippet}
            最初の窓を開ける
          </Button>
        </div>
      {:else}
        <div data-suisou-layout="stack gap-3" class="items">
          {#each detail.boxes as box}
            <QuestionBoxCard
              {box}
              ownerHandle={detail.profile?.handle ?? data.cleanHandle}
              isMain={box.rkey === detail.mainBoxRkey}
            />
          {/each}
        </div>
      {/if}
    {:catch}
      <LoadFailed />
    {/await}
  </div>
{:else}
  <div data-suisou-layout="stack gap-3" data-suisou="container-s py-4 px-3">
    {#await data.detail}
      {@render profileCard({ description: "読み込み中" }, true)}
      <div data-suisou-layout="stack gap-3" data-suisou="mt-4">
        <div data-suisou-layout="row">
          <MessageCircle data-suisou-text="fs-16" data-suisou="note" />
          <h2 data-suisou-text="fs-14 fw-700" data-suisou="note">メインの窓</h2>
        </div>
        <BoxSendView
          embedded
          loading
          box={placeholderBoxes(1)[0]}
          ownerProfile={null}
          cleanHandle={data.cleanHandle}
          ownerRegistered
          session={data.session}
        />
      </div>
    {:then detail}
      {@render profileCard(detail.profile)}

      {#if detail.box}
        <div data-suisou-layout="stack gap-3" data-suisou="mt-4">
          <div data-suisou-layout="row">
            <MessageCircle data-suisou-text="fs-16" data-suisou="note" />
            <h2 data-suisou-text="fs-14 fw-700" data-suisou="note">メインの窓</h2>
          </div>
          <BoxSendView
            embedded
            box={detail.box}
            ownerProfile={detail.profile}
            cleanHandle={data.cleanHandle}
            ownerRegistered={detail.ownerRegistered}
            session={data.session}
          />
        </div>
      {:else if detail.subBoxes.length === 0}
        <div data-suisou-tray data-suisou-layout="stack center" data-suisou="bd-dash p-4">
          <p data-suisou-text="fs-14" data-suisou="note">現在受付中の窓はありません</p>
        </div>
      {/if}

      {#if detail.subBoxes.length > 0}
        <div data-suisou-layout="stack gap-3" data-suisou="mt-4">
          <div data-suisou-layout="row">
            <MessageCircle data-suisou-text="fs-16" data-suisou="note" />
            <h2 data-suisou-text="fs-14 fw-700" data-suisou="note">
              {detail.box ? "その他の窓" : "窓"} ({detail.subBoxes.length})
            </h2>
          </div>
          <div data-suisou-layout="stack gap-3" class="items">
            {#each detail.subBoxes as box}
              <QuestionBoxCard {box} ownerHandle={detail.profile?.handle ?? data.cleanHandle} reachable={detail.ownerRegistered} />
            {/each}
          </div>
        </div>
      {/if}
    {:catch}
      <LoadFailed />
    {/await}
  </div>
{/if}
