# For a page that opens with CollectionHero. The including group makes the
# request in a before block and names the hero's title and the page's songs.
RSpec.shared_examples "a page with a collection hero" do
  def hero = page_content.at_css("[data-collection-hero]")

  it "opens with a hero titled for the collection" do
    expect(hero.at_css("h1").text.strip).to eq(hero_title)
  end

  it "plays and shuffles the page's songs from the hero's pills" do
    player = page_content.at_css("[data-controller~='play-all']")

    expect(player.at_css("[data-collection-hero] button[data-action='play-all#playAll']").text.strip).to eq("Play")
    expect(player.at_css("[data-collection-hero] button[data-action='play-all#shufflePlay']").text.strip).to eq("Shuffle")
    expect(player.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(song_count)
  end
end
