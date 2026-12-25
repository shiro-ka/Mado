<script lang="ts">
  import LoadFailed from "$lib/components/mado/LoadFailed.svelte";
  import { failureText, markUnhandled } from "$lib/api.js";
  import { Inbox } from "lucide-svelte";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import QuestionCard from "$lib/components/mado/QuestionCard.svelte";
  import { placeholderQuestions } from "$lib/placeholders.js";
  import Button from "$lib/components/ui/Button.svelte";
  import type { FilterTab, InboxItem } from "$lib/../types/index.js";

  interface Props {
    inbox: Promise<{ allQuestions: InboxItem[] }>;
    ownerAvatar?: string;
    showBoxTitle?: boolean;
  }

  let { inbox, ownerAvatar, showBoxTitle = true }: Props = $props();

  const tab = $derived((page.url.searchParams.get("tab") ?? "new") as FilterTab);

  const tabs: { key: FilterTab; label: string }[] = [
    { key: "new", label: "新しい声" },
    { key: "heard", label: "聞いた声" },
    { key: "all", label: "すべて" },
  ];

  type LocalState = "replied" | "done" | "open";
  const localState = new SvelteMap<string, LocalState>();
  let undoing = $state<string | null>(null);
  const sentAnswers = new SvelteMap<string, string[]>();
  const deleted = new SvelteSet<string>();
  const blocked = new SvelteSet<string>();

  $effect.pre(() => {
    inbox;
    untrack(() => {
      localState.clear();
      sentAnswers.clear();
      deleted.clear();
      blocked.clear();
    });
  });

  function setLocalState(rkey: string, kind: LocalState) {
    localState.set(rkey, kind);
  }

  function isHandled(q: { rkey: string; handled: boolean }) {
    const kind = localState.get(q.rkey);
    return kind ? kind !== "open" : q.handled;
  }

  const handledInTab = $derived.by(() => {
    tab;
    return untrack(() => new Map([...localState].map(([rkey, kind]) => [rkey, kind !== "open"])));
  });

  function inHandledTab(q: { rkey: string; handled: boolean }) {
    return handledInTab.get(q.rkey) ?? q.handled;
  }

  let undoFailed = $state<{ rkey: string; text: string } | null>(null);

  async function undoDone(rkey: string) {
    undoing = rkey;
    undoFailed = null;
    try {
      await markUnhandled(rkey);
      setLocalState(rkey, "open");
    } catch (err) {
      undoFailed = { rkey, text: failureText(err, "取り消せませんでした") };
    } finally {
      undoing = null;
    }
  }
</script>

{#await inbox}
  <div data-suisou-layout="row">
    {#each tabs as t}
      <span data-suisou-button aria-current={tab === t.key ? "page" : undefined}>
        {t.label}
        {#if t.key !== "all"}
          <span data-suisou-item="tag" data-suisou="invisible">0</span>
        {/if}
      </span>
    {/each}
  </div>
  <div data-suisou-layout="stack gap-3" class="items">
    {#each placeholderQuestions(4) as question}
      <QuestionCard {question} handled={false} {showBoxTitle} loading />
    {/each}
  </div>
{:then inbox}
  {@const allQuestions = inbox.allQuestions.filter(
    (q) => !deleted.has(q.rkey) && !(q.senderDid && blocked.has(q.senderDid)),
  )}
  {@const newCount = allQuestions.filter((q) => !isHandled(q)).length}
  {@const handledCount = allQuestions.length - newCount}
  {@const filtered = allQuestions.filter((q) => {
    if (tab === "new") return !inHandledTab(q);
    if (tab === "heard") return inHandledTab(q);
    return true;
  })}

  <div data-suisou-layout="row">
    {#each tabs as t}
      <a
        data-suisou-button
        href={`?tab=${t.key}`}
        aria-current={tab === t.key ? "page" : undefined}
      >
        {t.label}
        {#if t.key === "new"}
          <span data-suisou-item="tag" data-suisou="accent">{newCount}</span>
        {:else if t.key === "heard"}
          <span data-suisou-item="tag">{handledCount}</span>
        {/if}
      </a>
    {/each}
  </div>

  {#if filtered.length === 0}
    <div data-suisou-tray data-suisou-layout="stack gap-3 center" data-suisou-text="center" data-suisou="bd-dash p-4">
      <Inbox data-suisou-text="fs-32" data-suisou="note" />
      <div data-suisou-layout="stack gap-1 center">
        {#if tab === "all"}
          <p data-suisou-text="fs-16 fw-700">声がありません</p>
          <p data-suisou-text="fs-14" data-suisou="note">窓のURLをシェアして声を募りましょう</p>
        {:else if tab === "heard"}
          <p data-suisou-text="fs-16 fw-700">聞いた声はまだありません</p>
        {:else}
          <p data-suisou-text="fs-16 fw-700">声が届くのを待っています...</p>
        {/if}
      </div>
    </div>
  {:else}
    {#key tab}
      <div data-suisou-layout="stack gap-3" class="items">
        {#each filtered as question (question.rkey)}
          {#if tab === "new" && localState.get(question.rkey) === "done"}
            <div data-suisou-tray data-suisou-layout="row between" data-suisou="py-1">
              <span data-suisou-text="fs-14" data-suisou="note">聞いた声にしました</span>
              <Button variant="ghost" loading={undoing === question.rkey} onclick={() => undoDone(question.rkey)}>取り消す</Button>
            </div>
            {#if undoFailed?.rkey === question.rkey}
              <p role="alert" data-suisou-text="fs-12 end" data-suisou="px-2 error">{undoFailed.text}</p>
            {/if}
          {:else}
            <QuestionCard
              {question}
              handled={isHandled(question)}
              {ownerAvatar}
              {showBoxTitle}
              showNewTag={tab !== "new" && !isHandled(question)}
              sentAnswers={sentAnswers.get(question.rkey)}
              onReplied={(answerBody) => {
                setLocalState(question.rkey, "replied");
                sentAnswers.set(question.rkey, [...(sentAnswers.get(question.rkey) ?? []), answerBody]);
              }}
              onDone={() => setLocalState(question.rkey, "done")}
              onReopen={() => setLocalState(question.rkey, "open")}
              onBlocked={(did) => blocked.add(did)}
              onDeleted={() => deleted.add(question.rkey)}
            />
          {/if}
        {/each}
      </div>
    {/key}
  {/if}
{:catch}
  <LoadFailed />
{/await}
