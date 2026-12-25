<script lang="ts">
  import { User } from "lucide-svelte";

  interface Props {
    src?: string;
    handle?: string;
    size?: "small" | "large";
    figure?: boolean;
    alt?: string;
  }

  let { src, handle, size, figure = false, alt = "" }: Props = $props();

  const item = $derived(["circle", size, figure && "media-figure"].filter(Boolean).join(" "));
</script>

{#if src}
  <img {src} {alt} data-suisou-item={item} />
{:else}
  <span data-suisou-item={item}>
    {#if handle === undefined}
      <User data-suisou-text={size === "small" ? "fs-12" : "fs-16"} />
    {:else}
      {handle[0]?.toUpperCase() ?? "?"}
    {/if}
  </span>
{/if}
