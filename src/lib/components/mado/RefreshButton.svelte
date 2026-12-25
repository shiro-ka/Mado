<script lang="ts">
  import { RefreshCw } from "lucide-svelte";
  import { invalidateAll } from "$app/navigation";

  let refreshing = $state(false);
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      await invalidateAll();
    } finally {
      refreshing = false;
    }
  }
</script>

<button data-suisou-button="icon" class:refreshing onclick={refresh} disabled={refreshing} title="更新" aria-label="更新">
  <RefreshCw />
</button>

<style>
  .refreshing :global(svg) {
    animation: spin 800ms linear infinite;
  }
  @keyframes spin {
    to {
      rotate: 360deg;
    }
  }
</style>
