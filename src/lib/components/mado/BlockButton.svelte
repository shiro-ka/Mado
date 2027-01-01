<script lang="ts">
  import { blockSender, failureText, unblockSender } from "$lib/api.js";
  import { untrack } from "svelte";
  import { Ban, CheckCircle2, AlertCircle } from "lucide-svelte";
  import Button from "$lib/components/ui/Button.svelte";

  interface Props {
    senderDid: string;
    isBlocked?: boolean;
  }

  let { senderDid, isBlocked = false }: Props = $props();

  type State =
    | "idle"
    | "confirm"
    | "blocking"
    | "blocked"
    | "unblocking"
    | "block-error"
    | "unblock-error";

  let phase = $state<State>(untrack(() => (isBlocked ? "blocked" : "idle")));

  let errorText = $state("");

  async function block() {
    phase = "blocking";
    try {
      await blockSender(senderDid);
      phase = "blocked";
    } catch (err) {
      errorText = failureText(err, "ブロックに失敗しました");
      phase = "block-error";
    }
  }

  async function unblock() {
    phase = "unblocking";
    try {
      await unblockSender(senderDid);
      phase = "idle";
    } catch (err) {
      errorText = failureText(err, "解除に失敗しました");
      phase = "unblock-error";
    }
  }

  function handlePrimary() {
    if (phase === "idle" || phase === "block-error") phase = "confirm";
    else if (phase === "confirm") block();
  }
</script>

{#if phase === "blocked" || phase === "unblocking" || phase === "unblock-error"}
  <div data-suisou-layout="row wrap">
    <span data-suisou-item="tag">
      <CheckCircle2 />
      ブロック中
    </span>
    <Button variant="ghost" loading={phase === "unblocking"} onclick={unblock}>解除</Button>
    {#if phase === "unblock-error"}
      <span role="alert" data-suisou-layout="row gap-1" data-suisou-text="fs-12" data-suisou="error">
        <AlertCircle data-suisou-text="fs-16" />
        {errorText}
      </span>
    {/if}
  </div>
{:else}
  <div data-suisou-layout="row wrap">
    <Button
      variant={phase === "confirm" ? "destructive" : "outline"}
      loading={phase === "blocking"}
      onclick={handlePrimary}
    >
      {#snippet leftIcon()}<Ban />{/snippet}
      {phase === "confirm"
        ? "本当にブロックしますか？"
        : phase === "block-error"
          ? "再試行"
          : "声の送り主をブロック"}
    </Button>
    {#if phase === "confirm"}
      <Button variant="ghost" onclick={() => (phase = "idle")}>キャンセル</Button>
    {/if}
    {#if phase === "block-error"}
      <span role="alert" data-suisou-layout="row gap-1" data-suisou-text="fs-12" data-suisou="error">
        <AlertCircle data-suisou-text="fs-16" />
        {errorText}
      </span>
    {/if}
  </div>
{/if}
