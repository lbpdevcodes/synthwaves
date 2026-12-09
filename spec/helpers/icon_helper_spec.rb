require "rails_helper"

RSpec.describe IconHelper, type: :helper do
  def svg(markup) = Nokogiri::HTML.fragment(markup).at_css("svg")

  it "draws an outline icon in the current color" do
    icon = svg(helper.icon(:home))
    expect(icon["stroke"]).to eq("currentColor")
    expect(icon.at_css("path")["d"]).to be_present
  end

  it "sizes an outline icon at 24px unless asked otherwise" do
    expect(svg(helper.icon(:home))["class"]).to eq("w-6 h-6")
  end

  it "takes the classes it is asked for" do
    expect(svg(helper.icon(:album, css: "w-5 h-5 shrink-0"))["class"]).to eq("w-5 h-5 shrink-0")
  end

  it "hides an icon from screen readers, since its link or button names it" do
    expect(svg(helper.icon(:home))["aria-hidden"]).to eq("true")
  end

  it "still draws the sort arrows, which name themselves" do
    expect(svg(helper.icon(:sort_asc))["aria-label"]).to eq("Sorted ascending")
  end

  it "refuses an icon it doesn't have" do
    expect { helper.icon(:nonesuch) }.to raise_error(KeyError)
  end
end
