require "rails_helper"

RSpec.describe TrackRow::Component, type: :component do
  include ViewComponent::TestHelpers
  include Rails.application.routes.url_helpers

  let(:artist) { create(:artist, name: "Test Artist") }
  let(:album) { create(:album, title: "Test Album", artist: artist) }
  let(:track) { create(:track, title: "Test Song", artist: artist, album: album, duration: 245, track_number: 3) }

  def render_component(**options, &block)
    render_inline(described_class.new(track: track, **options), &block)
  end

  describe "hover styling" do
    it "tints the row on hover" do
      html = render_component
      row = html.at_css("[data-controller]")
      classes = row["class"]
      expect(classes.split).to include("hover:bg-raised")
      expect(classes).not_to include("gray-750")
    end
  end

  describe "stimulus wiring" do
    it "sets data-controller on the outer div" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-controller"]).to include("song-row")
    end

    it "sets track data values" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-track-id-value"]).to eq(track.id.to_s)
      expect(row["data-song-row-title-value"]).to eq("Test Song")
      expect(row["data-song-row-artist-value"]).to eq("Test Artist")
      expect(row["data-song-row-stream-url-value"]).to eq("/tracks/#{track.id}/stream")
    end

    it "has a play button with the correct data-action" do
      expect(render_component.css("button[data-action='song-row#play']")).to be_present
    end

    it "sets cover URL attribute when album has a cover image" do
      album.cover_image.attach(
        io: StringIO.new("fake image data"),
        filename: "cover.jpg",
        content_type: "image/jpeg"
      )
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-cover-url-value"]).to be_present
    end

    it "sets podcast attribute when artist is a podcast" do
      artist.update!(category: "podcast")
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-is-podcast-value"]).to eq("true")
    end

    it "omits cover URL and podcast attributes by default" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-cover-url-value"]).to be_nil
      expect(row["data-song-row-is-podcast-value"]).to be_nil
    end

    it "sets album title data attribute" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-album-title-value"]).to eq("Test Album")
    end

    it "sets duration data attribute" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-duration-value"]).to eq("245")
    end

    it "sets gain data attribute when the track has loudness analysis" do
      track.update!(loudness_lufs: -20.5, loudness_gain_db: 6.5)
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-gain-db-value"]).to eq("6.5")
    end

    it "omits gain data attribute when the track has not been analyzed" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-gain-db-value"]).to be_nil
    end

    it "omits native URL attributes when not in turbo native context" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-song-row-native-stream-url-value"]).to be_nil
      expect(row["data-song-row-native-cover-art-url-value"]).to be_nil
    end
  end

  describe "now-playing wiring" do
    it "includes now-playing in data-controller" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-controller"]).to include("now-playing")
    end

    it "sets data-now-playing-track-id-value to the track id" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-now-playing-track-id-value"]).to eq(track.id.to_s)
    end
  end

  describe "play button" do
    it "shows a play icon by default" do
      expect(render_component.css("button svg")).to be_present
    end

    it "shows the number when number is provided" do
      html = render_component(number: 7)
      number_span = html.at_css("button span")
      expect(number_span.text.strip).to eq("7")
    end

    it "shows number by default and play icon on hover when number is provided" do
      html = render_component(number: 7)
      number_span = html.at_css("button span")
      play_svg = html.at_css("button svg")
      expect(number_span["class"]).to include("group-hover/play:hidden")
      expect(play_svg["class"]).to include("hidden")
      expect(play_svg["class"]).to include("group-hover/play:block")
    end
  end

  describe "touch playback" do
    it "plays the track when the row body is tapped" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["data-action"]).to include("click->song-row#playFromRow")
    end

    it "gives visual press feedback on the row" do
      html = render_component
      row = html.at_css("[data-controller]")
      expect(row["class"]).to include("cursor-pointer")
      expect(row["class"].split).to include("active:bg-raised-strong")
    end

    it "always shows the play icon on touch devices when a number is present" do
      html = render_component(number: 7)
      number_span = html.at_css("button span")
      play_svg = html.at_css("button svg")
      expect(number_span["class"]).to include("coarse:hidden")
      expect(play_svg["class"]).to include("coarse:block")
    end
  end

  describe "title" do
    it "shows plain title by default" do
      html = render_component
      title_el = html.at_css(".font-medium")
      expect(title_el.text.strip).to eq("Test Song")
      expect(title_el.css("a")).to be_empty
    end

    it "links title when link_title is true" do
      html = render_component(link_title: true)
      link = html.at_css(".font-medium a")
      expect(link).to be_present
      expect(link.text.strip).to eq("Test Song")
      expect(link["href"]).to eq("/tracks/#{track.id}")
    end
  end

  describe "subtitle" do
    it "shows artist and album by default" do
      html = render_component
      subtitle = html.at_css(".text-sm.text-muted")
      expect(subtitle.text).to include("Test Artist")
      expect(subtitle.text).to include("Test Album")
    end

    it "links artist and album when link_subtitle is true" do
      html = render_component(link_subtitle: true)
      links = html.css(".text-sm.text-muted a")
      expect(links.size).to eq(2)
      expect(links[0].text.strip).to eq("Test Artist")
      expect(links[1].text.strip).to eq("Test Album")
    end

    it "hides album when show_album is false" do
      html = render_component(show_album: false)
      subtitle = html.at_css(".text-sm.text-muted")
      expect(subtitle.text).to include("Test Artist")
      expect(subtitle.text).not_to include("Test Album")
    end

    it "hides artist when it matches hide_artist_if" do
      html = render_component(hide_artist_if: artist, show_album: false)
      subtitle = html.at_css(".font-medium").parent.css(".text-sm.text-muted")
      expect(subtitle).to be_empty
    end

    it "shows artist when it differs from hide_artist_if" do
      other_artist = create(:artist, name: "Other Artist", user: album.user)
      other_track = create(:track, title: "Other Song", artist: other_artist, album: album, duration: 100)
      html = render_inline(described_class.new(track: other_track, hide_artist_if: artist, show_album: false))
      subtitle = html.at_css(".text-sm.text-muted")
      expect(subtitle.text).to include("Other Artist")
    end
  end

  describe "duration" do
    it "shows formatted duration by default" do
      html = render_component
      expect(html.text).to include("4:05")
    end

    it "hides duration when show_duration is false" do
      html = render_component(show_duration: false)
      expect(html.text).not_to include("4:05")
    end
  end

  describe "trailing slot" do
    it "renders trailing content" do
      html = render_component { |c| c.with_trailing { "<span class='extra'>Edit</span>".html_safe } }
      expect(html.at_css(".extra").text).to eq("Edit")
    end
  end

  describe "leading slot and row data" do
    it "renders the leading slot before the play button" do
      html = render_inline(described_class.new(track: create(:track))) { |c| c.with_leading { "<span id='grip'></span>".html_safe } }
      row = html.at_css("[data-controller~='song-row']")
      expect(row.at_css("#grip")).to be_present
      in_order = row.css("#grip, button[data-action='song-row#play']").map { |node| node["id"] || "play" }
      expect(in_order).to eq(["grip", "play"])
    end

    it "adds the given data attributes to the row" do
      html = render_inline(described_class.new(track: create(:track), row_data: {position: 7}))
      expect(html.at_css("[data-controller~='song-row']")["data-position"]).to eq("7")
    end
  end

  describe "on a phone" do
    it "keeps the play button in sight, since the title is a link and a tap on it leaves the page" do
      play = render_component(link_title: true).at_css("button[data-action='song-row#play']")

      expect(play["class"].split.grep(/sr-only|hidden/)).to be_empty
    end
  end

  describe "columns" do
    def row(html) = html.at_css("[data-controller~='song-row']")

    it "spans its list's columns, so each row lines up under the headings" do
      expect(row(render_component)["class"].split).to include("col-span-full", "grid-cols-subgrid")
    end

    it "moves the album into a column of its own when asked" do
      html = render_component(link_subtitle: true, album_column: true)

      expect(html.at_css("[data-track-album] a")["href"]).to eq(album_path(album))
      expect(html.at_css(".text-sm.text-muted").text).not_to include("Test Album")
    end

    it "keeps the album in the subtitle otherwise" do
      html = render_component

      expect(html.at_css("[data-track-album]")).to be_nil
      expect(html.at_css(".text-sm.text-muted").text).to include("Test Album")
    end

    it "shows the album's cover beside the title when asked" do
      album.cover_image.attach(io: StringIO.new("fake image"), filename: "cover.png", content_type: "image/png")

      expect(render_component(show_art: true).at_css("[data-track-art] img")).to be_present
    end

    it "draws a placeholder for an album without a cover" do
      art = render_component(show_art: true).at_css("[data-track-art]")

      expect(art).to be_present
      expect(art.at_css("img")).to be_nil
    end

    it "shows no cover unless asked" do
      expect(render_component.at_css("[data-track-art]")).to be_nil
    end
  end
end
