export function MapAttribution(
  { showPrivacy = true }: { showPrivacy?: boolean },
) {
  return (
    <div class="map-attribution">
      &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>
      {" "}
      &copy; <a href="https://carto.com/attributions">CARTO</a>
      {showPrivacy && (
        <>
          {" · "}
          <a href="/map-privacy.html">Map privacy</a>
        </>
      )}
    </div>
  );
}
