<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { AlertCircle, RefreshCw } from "lucide-svelte";
  import Button from "$lib/components/ui/Button.svelte";

  let retrying = $state(false);

  async function retry() {
    retrying = true;
    try {
      await invalidateAll();
    } finally {
      retrying = false;
    }
  }
</script>

<div data-suisou-tray data-suisou-layout="stack gap-3 center" data-suisou-text="center" data-suisou="bd-dash p-4">
  <AlertCircle data-suisou-text="fs-32" data-suisou="error" />
  <p data-suisou-text="fs-14" data-suisou="note">読み込めませんでした。時間をおいてもう一度お試しください</p>
  <Button variant="default" loading={retrying} onclick={retry}>
    {#snippet leftIcon()}<RefreshCw />{/snippet}
    もう一度読み込む
  </Button>
</div>
