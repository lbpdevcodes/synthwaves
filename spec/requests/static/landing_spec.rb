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

      it "headlines the page with the thesis, not the wordmark" do
        headings = Nokogiri::HTML(response.body).css("h1").map { |h1| h1.text.strip }
        expect(headings).to eq(["Stop renting your music."])
      end

      it "no longer pitches live TV" do
        expect(response.body).not_to match(/live TV|TV Guide|DVR/i)
      end

      it "pitches music ownership in the hero" do
        expect(response.body).to include("Stop renting your music")
        expect(response.body).to include("Start your collection")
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

      it "shows the night skyline as a postcard from your own server" do
        postcard = Nokogiri::HTML(response.body).at("figure:has(img[src*='hero2'])")
        expect(postcard.at("figcaption").text.strip).to eq("Greetings from your own server")
      end

      it "closes the hero with four decoration stripes, hidden from screen readers" do
        stripes = Nokogiri::HTML(response.body).at("[data-hero-stripes]")
        expect(stripes["aria-hidden"]).to eq("true")
        expect(stripes.css("div").map { |stripe| stripe["class"][/bg-[\w-]+/] }).to eq(%w[bg-decor-1 bg-decor-2 bg-decor-3 bg-decor-4])
      end

      it "no longer advertises app stores or the tech stack" do
        expect(response.body).not_to include("Download on the App Store")
        expect(response.body).not_to include("Coming Soon")
        expect(response.body).not_to include("Built with")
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

      it "sends the main button to sign-up" do
        link = Nokogiri::HTML(response.body).css("a").find { |a| a.text.strip == "Start your collection" }
        expect(link["href"]).to eq(new_registration_path)
      end

      it "makes Sign up the primary button, a primary fill with its own label" do
        link = Nokogiri::HTML(response.body).css("header a").find { |a| a.text.strip == "Sign up" }
        expect(link["class"].split).to include("bg-primary", "text-on-primary")
      end

      it "doesn't offer to host your own" do
        expect(response.body).not_to include("Host your own")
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
