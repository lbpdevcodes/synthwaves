require "rails_helper"

RSpec.describe PlayButtons::Component, type: :component do
  include ViewComponent::TestHelpers

  let(:html) { render_inline(described_class.new(title: "OutRun")) }

  def pill(action) = html.at_css("button[data-action='#{action}']")

  it "plays the page's songs from a pill labelled Play" do
    expect(pill("play-all#playAll").text.strip).to eq("Play")
    expect(pill("play-all#playAll")["aria-label"]).to eq("Play OutRun")
  end

  it "shuffles them from a pill labelled Shuffle" do
    expect(pill("play-all#shufflePlay").text.strip).to eq("Shuffle")
    expect(pill("play-all#shufflePlay")["aria-label"]).to eq("Shuffle OutRun")
  end

  it "fills both pills as the main action, each wearing its label" do
    [pill("play-all#playAll"), pill("play-all#shufflePlay")].each do |button|
      expect(button["class"].split).to include("rounded-full", "bg-primary", "text-on-primary")
    end
  end

  it "splits a phone's row between the two" do
    expect(html.at_css("[data-play-buttons]")["class"].split).to include("grid", "grid-cols-2")
  end
end
