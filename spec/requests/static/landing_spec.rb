require "rails_helper"

RSpec.describe "Static::Landing", type: :request do
  describe "GET /" do
    context "when not authenticated" do
      before { get root_path }

      it "returns http success" do
        expect(response).to have_http_status(:success)
      end

      it "displays the six feature cards" do
        features = Nokogiri::HTML(response.body).css("#features h3").map { |h3| h3.text.strip }
        expect(features).to eq(["Music Library", "Playlists", "Stream Anywhere", "Podcasts", "Internet Radio", "Videos"])
      end

      it "headlines the page with the wordmark" do
        headings = Nokogiri::HTML(response.body).css("h1").map { |h1| h1.text.strip }
        expect(headings).to eq(["synthwaves.fm"])
      end

      it "no longer pitches live TV" do
        expect(response.body).not_to match(/live TV|TV Guide|DVR/i)
      end

      it "says what it is in one line under the wordmark" do
        hero = Nokogiri::HTML(response.body).at("[data-hero]").text.squish
        expect(hero).to include("synthwaves.fm Self-hosted streaming for the music and videos you own.")
      end

      it "no longer headlines the page with renting" do
        expect(response.body).not_to include("Stop renting your music")
      end

      it "opens the page under the hero with the pitch to someone who would run their own server" do
        page = Nokogiri::HTML(response.body)
        expect(page.at("[data-hero]").text).not_to include("an open-source streaming server")
        expect(page.at("main > section:first-child").text.squish).to start_with("synthwaves.fm is an open-source streaming server")
      end

      it "describes the page as self-hosted in the title and meta description" do
        page = Nokogiri::HTML(response.body)
        expect(page.at("title").text).to include("Self-hosted")
        expect(page.at("meta[name=description]")["content"]).to include("open-source streaming server")
      end

      it "shows the true cost of renting as an itemized receipt" do
        expect(response.body).to include("Ten years of streaming, itemized.")
        expect(response.body).to include("$1,318.80")
        expect(response.body).to include("Songs you own")
        expect(response.body).to include("Take nothing with you")
      end

      it "states the ownership pillars" do
        expect(response.body).to include("Your files, forever")
        expect(response.body).to include("Your server, your rules")
        expect(response.body).to include("Any player you like")
      end

      it "links to the current GitHub repo" do
        expect(response.body).to include("https://github.com/lbpdevcodes/synthwaves")
        expect(response.body).not_to include("leopolicastro/synthwaves.fm")
      end

      it "shows the night skyline once, full-bleed behind the hero, as decoration" do
        skylines = Nokogiri::HTML(response.body).css("img[src*='hero2']")
        expect(skylines.size).to eq(1)
        expect(skylines.first.ancestors("[data-hero]")).to be_present
        expect(skylines.first["alt"]).to eq("")
      end

      it "sets the hero's words on a fade from the skyline into the page, not on a card" do
        hero = Nokogiri::HTML(response.body).at("[data-hero]")
        expect(hero.css(".hero-fade").size).to eq(1)
        expect(hero.css("[data-hero-card]")).to be_empty
      end

      it "keeps both calls to action in the hero" do
        links = Nokogiri::HTML(response.body).css("[data-hero] a").map { |a| a.text.strip }
        expect(links).to include("Host your own", "See what it does")
      end

      it "opens each section with an eyebrow line in the headline accent" do
        eyebrows = Nokogiri::HTML(response.body).css("main [data-eyebrow]")
        expect(eyebrows.map { |eyebrow| eyebrow.text.strip }).to eq(["The math of renting", "Features", "Apple apps", "Own it, for real", "Self-hosting"])
        expect(eyebrows.map { |eyebrow| eyebrow["class"].split }).to all(include("text-headline"))
      end

      it "centers every section heading but the receipt's" do
        headings = Nokogiri::HTML(response.body).css("main h2").reject { |h2| h2.ancestors("#renting").any? }
        expect(headings.size).to eq(5)
        expect(headings.map { |h2| h2["class"].split }).to all(include("text-center"))
      end

      it "sets every section heading in the display face's capitals" do
        headings = Nokogiri::HTML(response.body).css("main h2")
        expect(headings.size).to eq(6)
        expect(headings.map { |h2| h2["class"].split }).to all(include("font-display", "uppercase"))
      end

      it "raises the two app cards on the panel" do
        cards = Nokogiri::HTML(response.body).css("#apps .panel-backdrop")
        expect(cards.size).to eq(2)
      end

      it "sets every feature and pillar title in the display face, in ink" do
        titles = Nokogiri::HTML(response.body).css("main h3")
        expect(titles.size).to eq(15)
        expect(titles.map { |h3| h3["class"].split }).to all(include("font-display", "text-ink"))
      end

      it "alternates the tile color by section: flamingo, coral, flamingo, each with its own label" do
        page = Nokogiri::HTML(response.body)
        tiles = %w[features apps self-host].to_h do |section|
          [section, page.css("##{section} [data-feature-tile]").map { |tile| tile["class"].split.grep(/\A(bg|text-on)-decor/) }.uniq]
        end
        expect(tiles).to eq(
          "features" => [%w[bg-decor-1 text-on-decor-1]],
          "apps" => [%w[bg-decor-2 text-on-decor-2]],
          "self-host" => [%w[bg-decor-1 text-on-decor-1]]
        )
      end

      it "no longer announces apps as coming soon, or lists the tech stack" do
        expect(response.body).not_to include("Coming Soon")
        expect(response.body).not_to include("Built with")
      end

      it "names the Apple devices the apps run on" do
        apps = Nokogiri::HTML(response.body).at("#apps").text
        expect(apps).to include("iPhone", "iPad", "Apple Watch", "Mac")
      end

      it "links to the App Store listing and the Mac download" do
        links = Nokogiri::HTML(response.body).css("#apps a").map { |a| a["href"] }
        expect(links).to contain_exactly("https://apps.apple.com/app/synthwaves-fm/id6760940326", "/download")
      end

      it "says what it takes to run a server" do
        needs = Nokogiri::HTML(response.body).css("#self-host h3").map { |h3| h3.text.strip }
        expect(needs).to eq(["One container", "No database server", "Your disk or your bucket", "Open source"])
      end

      it "points a self-hoster at the setup guide" do
        guide = Nokogiri::HTML(response.body).css("#self-host a").map { |a| a["href"] }
        expect(guide).to include("https://github.com/lbpdevcodes/synthwaves#deployment")
      end
    end

    context "when sign-up is closed" do
      before do
        Flipper.disable(:open_registration)
        get root_path
      end

      it "offers to host your own copy from GitHub" do
        links = Nokogiri::HTML(response.body).css("a").select { |a| a.text.strip == "Host your own" }
        expect(links.map { |a| a["href"] }.uniq).to eq(["https://github.com/lbpdevcodes/synthwaves"])
      end

      it "offers no sign-up link" do
        expect(response.body).not_to include(new_registration_path)
      end
    end

    context "when sign-up is open" do
      before do
        Flipper.enable(:open_registration)
        get root_path
      end

      it "still sends both main buttons to GitHub" do
        links = Nokogiri::HTML(response.body).css("a").select { |a| a.text.strip == "Host your own" }
        expect(links.map { |a| a["href"] }).to eq(["https://github.com/lbpdevcodes/synthwaves"] * 2)
      end

      it "offers Sign up as a header link, not a filled button" do
        link = Nokogiri::HTML(response.body).css("header a").find { |a| a.text.strip == "Sign up" }
        expect(link["href"]).to eq(new_registration_path)
        expect(link["class"].split).not_to include("bg-primary")
      end
    end

    context "when authenticated" do
      let(:user) { User.create!(email_address: "test@example.com", password: "password123") }

      before do
        post session_path, params: {email_address: user.email_address, password: "password123"}
      end

      it "redirects to library" do
        get root_path
        expect(response).to redirect_to(library_path)
      end
    end
  end
end
