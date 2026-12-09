# For a page that opens with CollectionHero. The including group makes the
# request in a before block and names the hero's title and the page's songs.
RSpec.shared_examples "a page with a collection hero" do |eyebrow|
  def hero = page_content.at_css("[data-collection-hero]")

  it "opens with a hero: the eyebrow over the title" do
    expect(hero.at_css("[data-collection-eyebrow]").text.strip).to eq(eyebrow)
    expect(hero.at_css("h1").text.strip).to eq(hero_title)
  end

  it "plays and shuffles the page's songs from the hero" do
    player = page_content.at_css("[data-controller~='play-all']")

    expect(player.at_css("[data-collection-hero] button[data-action='play-all#playAll']")).to be_present
    expect(player.at_css("[data-collection-hero] button[data-action='play-all#shufflePlay']")).to be_present
    expect(player.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(song_count)
  end
end
