require "rails_helper"

RSpec.describe TrackList::Component, type: :component do
  include ViewComponent::TestHelpers

  def render_list(**options)
    render_inline(described_class.new(**options)) { "<div class='row' data-controller='song-row'></div>".html_safe }
  end

  def headings(html) = html.css("[data-track-list-headings] > *").map { |cell| cell.text.strip }

  it "heads the columns #, Title and duration" do
    expect(headings(render_list)).to eq(["#", "Title", ""])
  end

  it "heads an album column when the rows have one" do
    expect(headings(render_list(album_column: true))).to eq(["#", "Title", "Album", ""])
  end

  it "hides the clock on a phone, where the rows hide their durations" do
    clock = render_list.at_css("[data-track-list-headings] [aria-label='Duration']")

    expect(clock["class"].split).to include("hidden", "sm:inline-block")
  end

  it "names the duration column for screen readers" do
    expect(render_list.at_css("[data-track-list-headings] [aria-label='Duration']")).to be_present
  end

  it "keeps its rows together in one container, apart from the headings" do
    rows = render_list.at_css("[data-track-list-rows]")

    expect(rows.at_css(".row")).to be_present
    expect(rows.at_css("[data-track-list-headings]")).to be_nil
  end

  it "lets the page attach data to the rows' container, such as a sortable controller" do
    rows = render_list(rows_data: {controller: "sortable"}).at_css("[data-track-list-rows]")

    expect(rows["data-controller"]).to eq("sortable")
  end

  it "drops the headings when asked" do
    expect(render_list(headings: false).at_css("[data-track-list-headings]")).to be_nil
  end

  it "lays its columns out once, for headings and rows alike" do
    list = render_list(album_column: true).at_css("[data-track-list]")

    expect(list["class"]).to include("md:grid-cols-")
    expect(list.at_css("[data-track-list-rows]")["class"].split).to include("grid-cols-subgrid", "col-span-full")
  end
end
