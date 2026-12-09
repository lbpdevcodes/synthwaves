require "rails_helper"

RSpec.describe PageHeader::Component, type: :component do
  include ViewComponent::TestHelpers

  it "titles the page in the display face" do
    title = render_inline(described_class.new(title: "Albums")).at_css("h1")

    expect(title.text.strip).to eq("Albums")
    expect(title["class"]).to include("font-display")
  end

  it "adds a subtitle under the title" do
    html = render_inline(described_class.new(title: "Albums", subtitle: "24 albums"))

    expect(html.at_css("h1 + p").text.strip).to eq("24 albums")
  end

  it "has no subtitle unless given one" do
    expect(render_inline(described_class.new(title: "Albums")).at_css("h1 + p")).to be_nil
  end

  it "links back to where the page sits" do
    link = render_inline(described_class.new(title: "OutRun", back_label: "Albums", back_path: "/albums")).at_css("a")

    expect(link["href"]).to eq("/albums")
    expect(link.text.strip).to eq("Albums")
  end

  it "has no back link unless given one" do
    expect(render_inline(described_class.new(title: "Albums")).at_css("a")).to be_nil
  end

  it "puts the page's actions beside the title" do
    html = render_inline(described_class.new(title: "Albums")) do |header|
      header.with_actions { "<a href='/albums/new'>New album</a>".html_safe }
    end

    expect(html.at_css("[data-page-actions] a")["href"]).to eq("/albums/new")
  end
end
