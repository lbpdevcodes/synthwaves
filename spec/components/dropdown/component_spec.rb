require "rails_helper"

RSpec.describe Dropdown::Component, type: :component do
  include ViewComponent::TestHelpers

  it "renders the trigger slot" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Menu" }
      "Items"
    end
    button = html.at_css("[data-action='dropdown#toggle']")
    expect(button.text).to include("Menu")
  end

  it "renders menu content" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Open" }
      "<a href='/profile'>Profile</a>".html_safe
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu.at_css("a")["href"]).to eq("/profile")
  end

  it "positions menu to the right by default" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu["class"]).to include("right-0")
  end

  it "positions menu to the left when specified" do
    html = render_inline(described_class.new(position: :left)) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu["class"]).to include("left-0")
  end

  it "applies custom width" do
    html = render_inline(described_class.new(width: "w-64")) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu["class"]).to include("w-64")
  end

  it "has the dropdown Stimulus controller" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    expect(html.at_css("[data-controller='dropdown']")).to be_present
  end

  it "starts with menu hidden" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu["class"]).to include("hidden")
  end

  it "opens the menu below its trigger by default" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu["class"].split).to include("mt-2")
    expect(menu["class"].split).not_to include("bottom-full")
  end

  it "opens the menu above its trigger when it sits at the foot of the screen" do
    html = render_inline(described_class.new(direction: :up)) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    menu = html.at_css("[data-dropdown-target='menu']")
    expect(menu["class"].split).to include("bottom-full", "mb-2")
    expect(menu["class"].split).not_to include("mt-2")
  end

  it "names an icon-only trigger for screen readers" do
    html = render_inline(described_class.new(label: "More actions")) do |dropdown|
      dropdown.with_trigger { "…" }
      "Content"
    end
    expect(html.at_css("[data-action='dropdown#toggle']")["aria-label"]).to eq("More actions")
  end

  it "leaves a trigger with its own text unlabelled" do
    html = render_inline(described_class.new) do |dropdown|
      dropdown.with_trigger { "Open" }
      "Content"
    end
    expect(html.at_css("[data-action='dropdown#toggle']")["aria-label"]).to be_nil
  end
end
