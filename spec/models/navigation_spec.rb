require "rails_helper"

RSpec.describe Navigation do
  let(:home) { Navigation::Item.new(label: "Home", path: "/library") }
  let(:albums) { Navigation::Item.new(label: "Albums", path: "/albums") }
  let(:videos) { Navigation::Item.new(label: "Videos", path: "/tv", prefixes: %w[/tv /videos /folders]) }
  let(:podcasts) { Navigation::Item.new(label: "Podcasts", path: "/tv?tab=podcasts") }
  let(:playlists) { Navigation::Item.new(label: "All Playlists", path: "/playlists") }
  let(:road_trip) { Navigation::Item.new(label: "Road Trip", path: "/playlists/7") }
  let(:items) { [home, albums, videos, podcasts, playlists, road_trip] }

  def current_labels(fullpath)
    navigation = Navigation.new(items, fullpath)
    items.select { |item| navigation.current?(item) }.map(&:label)
  end

  it "marks the item whose path is the page's" do
    expect(current_labels("/library")).to eq(["Home"])
  end

  it "marks the item a page sits under" do
    expect(current_labels("/albums/3")).to eq(["Albums"])
  end

  it "marks the item whatever the page's query" do
    expect(current_labels("/albums?sort=title&page=2")).to eq(["Albums"])
  end

  it "marks an item through any of its prefixes" do
    expect(current_labels("/videos/12")).to eq(["Videos"])
  end

  it "marks only the closest item when two cover the page" do
    expect(current_labels("/tv?tab=podcasts")).to eq(["Podcasts"])
  end

  it "keeps a query item current on its later pages" do
    expect(current_labels("/tv?tab=podcasts&page=2")).to eq(["Podcasts"])
  end

  it "marks one playlist, not All Playlists, on that playlist's page" do
    expect(current_labels("/playlists/7")).to eq(["Road Trip"])
  end

  it "does not mistake a longer word for a prefix" do
    expect(current_labels("/albums-archive")).to be_empty
  end

  it "marks nothing on a page outside every item" do
    expect(current_labels("/stats")).to be_empty
  end

  it "uses the item's own path when it names no prefixes" do
    expect(albums.prefixes).to eq(["/albums"])
  end
end
