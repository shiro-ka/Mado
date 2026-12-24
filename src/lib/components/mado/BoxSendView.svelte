<script lang="ts">
  import { LogIn } from "lucide-svelte";
  import OwnerLine from "$lib/components/mado/OwnerLine.svelte";
  import SendQuestionForm from "$lib/components/mado/SendQuestionForm.svelte";
  import LoginButton from "$lib/components/shell/LoginButton.svelte";
  import { boxStatus } from "$lib/boxStatus.js";
  import type { QuestionBox } from "$lib/../types/index.js";

  interface OwnerProfile {
    handle?: string;
    displayName?: string;
    avatar?: string;
  }

  interface Props {
    box: QuestionBox;
    ownerProfile: OwnerProfile | null;
    cleanHandle: string;
    ownerRegistered: boolean;
    session: { handle: string } | null;
    embedded?: boolean;
    loading?: boolean;
  }

  let { box, ownerProfile, cleanHandle, ownerRegistered, session, embedded = false, loading = false }: Props = $props();

  const status = $derived(boxStatus(box, ownerRegistered));
</script>

{#snippet summary()}
<div data-suisou-layout="stack" class="summary">
  <div data-suisou-layout="row wrap">
    <p data-suisou-text="fs-20 fw-700 break" class="title">{box.title}</p>
    <span data-suisou-item="tag" data-suisou={status.tone}>{status.label}</span>
  </div>
  {#if box.description}
    <p data-suisou-text="fs-14 pre-line" data-suisou="note" class="doc">{box.description}</p>
  {/if}
</div>
{/snippet}

{#snippet sendArea()}
  {#if !ownerRegistered}
    <div data-suisou-layout="stack center" data-suisou-text="center">
      <p data-suisou-text="fs-14 fw-700">この窓はいま、声を受け取れません</p>
      <p data-suisou-text="fs-12" data-suisou="note">オーナーがMadoにログインし直すまでお待ちください。</p>
    </div>
  {:else if !box.isOpen}
    <div data-suisou-layout="stack center" data-suisou-text="center">
      <p data-suisou-text="fs-14 fw-700">現在この窓は受付停止中です</p>
      <p data-suisou-text="fs-12" data-suisou="note">オーナーが受付を再開するまでお待ちください。</p>
    </div>
  {:else if !session}
    <div data-suisou-layout="stack center" data-suisou-text="center">
      <span data-suisou-item="square"><LogIn data-suisou-text="fs-20" data-suisou="accent" /></span>
      <div data-suisou-layout="stack gap-1 center">
        <p data-suisou-text="fs-14 fw-700">声を送るにはログインが必要です</p>
        <p data-suisou-text="fs-12" data-suisou="note" class="doc">
          Blueskyアカウントでログインして声を送りましょう。
          送り主はオーナーのみに開示されます。
        </p>
      </div>
      <div data-suisou-layout="stack gap-1 center">
        <LoginButton label="ログインして声を送る" />
        <LoginButton look="other" />
      </div>
    </div>
  {:else}
    <SendQuestionForm
      boxOwnerDid={box.ownerDid}
      boxRkey={box.rkey}
      senderHandle={session.handle}
    />
  {/if}
{/snippet}

{#if embedded}
  <div data-suisou-tray data-suisou-layout="stack gap-0" data-suisou="p-0" aria-busy={loading || undefined} inert={loading}>
    {@render summary()}
    <div data-suisou="bd-top p-4">
      {@render sendArea()}
    </div>
  </div>
{:else}
  <div data-suisou-layout="stack gap-3" class="view">
    <h1 data-suisou-text="fs-24 fw-700">声を送る</h1>

    <div data-suisou-tray data-suisou-layout="stack gap-0" data-suisou="p-0">
      <OwnerLine
        handle={ownerProfile?.handle ?? cleanHandle}
        displayName={ownerProfile?.displayName}
        avatar={ownerProfile?.avatar}
        data-suisou="bd-bottom py-3 px-4"
      />

      {@render summary()}
    </div>

    <div data-suisou-tray data-suisou="p-4">
      {@render sendArea()}
    </div>
  </div>
{/if}

<style>
  .summary {
    padding: var(--suisou-space-3) var(--suisou-space-4) var(--suisou-space-4);
  }
  .title {
    flex: 0 1 auto;
    min-width: 0;
  }
</style>
